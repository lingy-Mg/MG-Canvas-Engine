import {validCardStyle} from "../core/card.ts";
import {connectorHeads,connectorPatterns,isCard,isFlowLabelDirection,isFlowNodeStyle,isHexPaint,isMindDensitySettings,
  MAX_CONNECTOR_STROKE,MAX_PATH_STROKE,MAX_SHAPE_STROKE,validFlowLabelSize} from "../core/document.ts";
import type {BoardObject,CardObject,Connector,ImageObject,MindMap,ShapeObject,VectorPath} from "../core/document.ts";
import {SECTION_COLORS,type SectionObject} from "../core/section.ts";
import {validCellStyle,type CellStyle} from "../core/table.ts";
import {automaticTextColor,isTextWeight} from "../core/text-style.ts";
import {inkTools,inkVersions,isHighlighter,NOTE_BRUSH_VERSION,validInkBrush,type InkBrush,type InkTool} from "./ink.ts";
import {isPlainSticky} from "./card-content.ts";

type FramePaint=Pick<ShapeObject,"fill"|"stroke"|"strokeWidth"|"cornerRadius">;
type CardPaint=FramePaint&Pick<CardObject,"content">;
type NodeStyle=FramePaint&Pick<ShapeObject,"labelFontSize"|"labelFontWeight"|"labelDirection"|"nodeStyle"|"linePattern">;
type PathStyle=Pick<VectorPath,"stroke"|"strokeWidth"|"fill"|"linePattern">;
type Brush=Pick<InkBrush,"color"|"baseWidth">;
export type CreationStyles=Readonly<Partial<{
  text:CardPaint; sticky:CardPaint; markdown:CardPaint;
  rect:NodeStyle; diamond:NodeStyle; triangle:NodeStyle;
  connector:Pick<Connector,"routing"|"stroke"|"strokeWidth"|"linePattern"|"arrow"|"arrowhead"|"labelFontSize"|"labelFontWeight">;
  mindmap:Pick<MindMap,"theme"|"skin"|"scale"|"spacing"|"density">;
  section:Pick<SectionObject,"color">;
  table:CellStyle; image:Pick<ImageObject,"lockAspect"|"shadow">;
  path:PathStyle; closedPath:PathStyle;
}&Record<InkTool,Brush>>>;
export type StyleKey=keyof CreationStyles;
export const styleNames:Record<StyleKey,string>={
  text:"无底色文字",sticky:"便签",markdown:"Markdown 文档",rect:"矩形",diamond:"菱形",triangle:"三角形",
  connector:"连线",table:"表格",section:"区域框",mindmap:"脑图",image:"图片",path:"开放路径",closedPath:"闭合路径",
  pen:"普通笔",pencil:"铅笔",fountain:"钢笔",brush:"画笔",marker:"马克笔",highlighter:"荧光笔"
};
export const styleKeys=Object.keys(styleNames) as StyleKey[];

export function styleKey(item:BoardObject):StyleKey|undefined{
  if(isCard(item))return item.content.kind==="tier"||item.content.kind==="calculator"||item.content.kind==="todo"?undefined:isPlainSticky(item)?"text":item.content.kind;
  switch(item.kind){
    case "shape":return item.shape;
    case "path":return item.closed?"closedPath":"path";
    case "ink":return isHighlighter(item.brushVersion)?"highlighter":inkTools.find(key=>inkVersions[key]===item.brushVersion);
    case "timer":case "attachment":case "gantt":case "calendar":return;
    default:return item.kind;
  }
}

// Capture appearance only. Never store labels, cell data, IDs, geometry, or bindings.
export function captureStyle(item:BoardObject,cell?:{row:number;col:number}):CreationStyles{
  switch(item.kind){
    case "shape":{
      const {fill,stroke,strokeWidth,cornerRadius,labelFontSize,labelFontWeight,labelDirection,nodeStyle}=item;
      const frame={fill,stroke,strokeWidth,cornerRadius};
      if(isCard(item)){
        if(item.content.kind==="tier"||item.content.kind==="calculator"||item.content.kind==="todo")return {};
        const {media:_files,...content}=item.content;
        return {[styleKey(item)!]:{...frame,content}};
      }
      return {[item.shape]:{...frame,labelFontSize,labelFontWeight,labelDirection,nodeStyle,...(item.linePattern&&{linePattern:item.linePattern})}};
    }
    case "text":{
      const {fontSize,fontFamily,fontWeight,italic,align}=item;
      return {text:{fill:"transparent",stroke:"#be9b50",strokeWidth:0,cornerRadius:3,
        content:{kind:"sticky",fontSize,fontFamily,fontWeight,italic,align,color:automaticTextColor(item)?undefined:item.color}}};
    }
    case "table":return {table:{...item.style,...(cell&&item.cells[cell.row]?.[cell.col]?.style)}};
    case "mindmap":{
      const {theme,skin,spacing,scale,density}=item;
      return {mindmap:{theme,skin,spacing,scale,...(density?{density}:{})}};
    }
    case "section":return {section:{color:item.color}};
    case "image":return {image:{shadow:item.shadow,lockAspect:item.lockAspect}};
    case "path":return {[styleKey(item)!]:{stroke:item.stroke,strokeWidth:item.strokeWidth,fill:item.fill,...(item.linePattern&&{linePattern:item.linePattern})}};
    case "ink":return item.brushVersion===NOTE_BRUSH_VERSION?{}:{[styleKey(item)!]:{color:item.color,baseWidth:item.baseWidth}};
    case "connector":{
      const {routing,stroke,strokeWidth,linePattern,arrow,arrowhead,labelFontSize,labelFontWeight}=item;
      return {connector:{routing,stroke,strokeWidth,linePattern,arrow,arrowhead,labelFontSize,labelFontWeight}};
    }
    case "timer":case "attachment":case "gantt":case "calendar":return {};
  }
}

type Fields=Record<string,unknown>;
const record=(v:unknown):v is Fields=>!!v&&typeof v==="object"&&!Array.isArray(v);
const range=(v:unknown,min:number,max:number)=>typeof v==="number"&&v>=min&&v<=max;
const oneOf=(v:unknown,values:readonly unknown[])=>values.includes(v);
function validStyle(key:StyleKey,v:Fields){
  const only=(...keys:string[])=>Object.keys(v).every(k=>keys.includes(k));
  const labels=["labelFontSize","labelFontWeight"];
  const label=()=>!("labelFontSize" in v&&!validFlowLabelSize(v.labelFontSize)||"labelFontWeight" in v&&!isTextWeight(v.labelFontWeight));
  const frame=["fill","stroke","strokeWidth","cornerRadius"];
  const pattern=()=>!("linePattern" in v)||oneOf(v.linePattern,["solid","dashed"]);
  const paint=()=>(v.fill==="transparent"||isHexPaint(v.fill))&&isHexPaint(v.stroke)&&
    (!("strokeWidth" in v)||range(v.strokeWidth,0,MAX_SHAPE_STROKE))&&range(v.cornerRadius,0,1e6);
  switch(key){
    case "text":case "sticky":case "markdown":return cardStyle();
    case "rect":case "diamond":case "triangle":return shapeStyle();
    case "image":return only("shadow","lockAspect")&&Object.values(v).every(value=>value===false);
    case "table":return validCellStyle(v);
    case "section":return only("color")&&oneOf(v.color,SECTION_COLORS);
    case "mindmap":return mapStyle();
    case "pen":case "pencil":case "fountain":case "brush":case "marker":case "highlighter":
      return only("color","baseWidth")&&validInkBrush(v as Brush);
    case "path":case "closedPath":return pathStyle();
    case "connector":return connectorStyle();
  }

  function cardStyle(){
    return only(...frame,"content")&&paint()&&validCardStyle(v.content)&&!v.content.media&&v.content.kind===(key==="markdown"?"markdown":"sticky")&&
      (key==="text"?v.fill==="transparent"&&v.strokeWidth===0:key==="markdown"||v.fill!=="transparent");
  }
  function shapeStyle(){
    return only(...frame,...labels,"labelDirection","nodeStyle","linePattern")&&pattern()&&paint()&&label()&&
      (!("labelDirection" in v)||isFlowLabelDirection(v.labelDirection))&&(!("nodeStyle" in v)||isFlowNodeStyle(v.nodeStyle));
  }
  function mapStyle(){
    return only("theme","skin","spacing","scale","density")&&(!("density" in v)||isMindDensitySettings(v.density))&&
      (!("theme" in v)||typeof v.theme==="string"&&v.theme.length<=100)&&
      (!("skin" in v)||oneOf(v.skin,["rounded","square","capsule"]))&&(!("spacing" in v)||range(v.spacing,4,80))&&(!("scale" in v)||range(v.scale,.5,2));
  }
  function pathStyle(){
    return only("stroke","strokeWidth","fill","linePattern")&&pattern()&&isHexPaint(v.stroke)&&range(v.strokeWidth,.25,MAX_PATH_STROKE)&&
      (!("fill" in v)||key==="closedPath"&&isHexPaint(v.fill));
  }
  function connectorStyle(){
    return only("routing","stroke","strokeWidth","arrow","linePattern","arrowhead",...labels)&&label()&&
      isHexPaint(v.stroke)&&(!("strokeWidth" in v)||range(v.strokeWidth,.25,MAX_CONNECTOR_STROKE))&&
      oneOf(v.routing,["straight","orthogonal","curve"])&&oneOf(v.arrow,["none","start","end","both"])&&
      (!("linePattern" in v)||oneOf(v.linePattern,connectorPatterns))&&(!("arrowhead" in v)||oneOf(v.arrowhead,connectorHeads));
  }
}

/** Local storage may be corrupt or from a newer build. Reject bad entries independently. */
export function readStyles(input:unknown):CreationStyles{
  if(!record(input))return {};
  return Object.fromEntries(styleKeys.flatMap(key=>{
    const value=input[key];
    return record(value)&&validStyle(key,value)?[[key,value]]:[];
  }));
}
