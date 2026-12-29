import {DEFAULT_SHAPE_STROKE,flowLabelDefaults,MAX_SHAPE_STROKE,isCard,isFlowLabelDirection,isFlowNodeStyle,isHexPaint,validFlowLabelSize} from "../core/document.ts";
import type {BoardDocument,FlowNodeStyle,Id,ShapeObject} from "../core/document.ts";
import {isTextWeight} from "../core/text-style.ts";

export type NodePaint=Readonly<{fill:string;stroke:string;strokeWidth:number;cornerRadius?:number;keepFill:boolean;linePattern?:ShapeObject["linePattern"]}>;
export type NodeChange=Partial<Omit<NodePaint,"keepFill">>&Partial<Pick<ShapeObject,"labelFontSize"|"labelDirection">>&{
  preserveShape?:boolean;labelFontWeight?:ShapeObject["labelFontWeight"]|null;keepFill?:boolean;align?:FlowNodeStyle["align"];
  verticalAlign?:FlowNodeStyle["verticalAlign"];textColor?:string|null;
};

export function nodePaint(item:ShapeObject):NodePaint{
  return {fill:item.fill,stroke:item.stroke,strokeWidth:item.strokeWidth??DEFAULT_SHAPE_STROKE,
    ...(item.linePattern==="dashed"&&{linePattern:item.linePattern}),
    ...(item.shape==="rect"&&{cornerRadius:item.cornerRadius}),keepFill:!!item.nodeStyle?.keepFill};
}
export function validNodePaint(p:NodePaint){
  return !!p&&(isHexPaint(p.fill)||p.fill==="transparent")&&isHexPaint(p.stroke)&&typeof p.keepFill==="boolean"&&
    (p.linePattern===undefined||p.linePattern==="dashed"||p.linePattern==="solid")&&
    Number.isFinite(p.strokeWidth)&&p.strokeWidth>=0&&p.strokeWidth<=MAX_SHAPE_STROKE&&
    (p.cornerRadius===undefined||Number.isFinite(p.cornerRadius)&&p.cornerRadius>=0);
}

function validNodeChange(patch:NodeChange){
  const {fill,stroke,strokeWidth,cornerRadius,labelDirection,labelFontSize,labelFontWeight}=patch;
  return !(fill!==undefined&&fill!=="transparent"&&!isHexPaint(fill)||stroke!==undefined&&!isHexPaint(stroke)||
    patch.linePattern!==undefined&&patch.linePattern!=="solid"&&patch.linePattern!=="dashed"||
    strokeWidth!==undefined&&(!Number.isFinite(strokeWidth)||strokeWidth<0||strokeWidth>MAX_SHAPE_STROKE)||
    cornerRadius!==undefined&&(!Number.isFinite(cornerRadius)||cornerRadius<0)||
    labelDirection!==undefined&&!isFlowLabelDirection(labelDirection)||labelFontSize!==undefined&&!validFlowLabelSize(labelFontSize)||
    labelFontWeight!=null&&!isTextWeight(labelFontWeight));
}

function applyNodePaint(s:ShapeObject,patch:NodeChange){
  const {fill,stroke,strokeWidth,cornerRadius,labelFontSize,labelFontWeight,labelDirection}=patch;
  const next={...s};
  if(fill!==undefined)next.fill=fill;
  if(stroke!==undefined)next.stroke=stroke;
  if(patch.linePattern==="dashed")next.linePattern="dashed";
  else if(patch.linePattern==="solid")delete next.linePattern;
  if(strokeWidth!==undefined&&strokeWidth!==(s.strokeWidth??DEFAULT_SHAPE_STROKE))next.strokeWidth=strokeWidth;
  // Keep square wireframes and fully round shapes intact when picking a built-in color.
  if(cornerRadius!==undefined&&s.shape==="rect"&&
      !(patch.preserveShape&&(s.cornerRadius===0||s.cornerRadius===Math.min(s.width,s.height)/2)))next.cornerRadius=cornerRadius;
  if(labelFontSize!==undefined&&labelFontSize!==(s.labelFontSize??flowLabelDefaults.shape.size))next.labelFontSize=labelFontSize;
  if(labelFontWeight===null)delete next.labelFontWeight;
  else if(labelFontWeight!==undefined)next.labelFontWeight=labelFontWeight;
  if(labelDirection!==undefined&&labelDirection!==(s.labelDirection??"horizontal"))next.labelDirection=labelDirection;
  return next;
}

function changedNode(s:ShapeObject,patch:NodeChange){
  const {align,verticalAlign,keepFill,textColor}=patch;
  const next=applyNodePaint(s,patch),style={...s.nodeStyle};
  if(align==="center")delete style.align;else if(align!==undefined)style.align=align;
  if(verticalAlign==="middle")delete style.verticalAlign;else if(verticalAlign!==undefined)style.verticalAlign=verticalAlign;
  if(keepFill)style.keepFill=true;else if(keepFill===false)delete style.keepFill;
  if(textColor===null)delete style.textColor;else if(textColor!==undefined)style.textColor=textColor;
  if(!isFlowNodeStyle(style))return;
  if(style.align!==s.nodeStyle?.align||style.verticalAlign!==s.nodeStyle?.verticalAlign||
      style.keepFill!==s.nodeStyle?.keepFill||style.textColor!==s.nodeStyle?.textColor){
    if(Object.keys(style).length)next.nodeStyle=style;else delete next.nodeStyle;
  }
  return next;
}

/** One atomic edit. Changing appearance never changes the node box, label, ports or routing. */
export function planNodeChange(doc:BoardDocument,ids:readonly Id[],patch:NodeChange){
  if(!validNodeChange(patch))return;
  const result=new Map<Id,ShapeObject>();
  for(const id of ids){
    const s=doc.objects[id];if(s?.kind!=="shape"||isCard(s))return;
    const next=changedNode(s,patch);
    if(!next)return;
    if(next.fill!==s.fill||next.stroke!==s.stroke||next.strokeWidth!==s.strokeWidth||next.cornerRadius!==s.cornerRadius||next.linePattern!==s.linePattern||
        next.labelFontSize!==s.labelFontSize||next.labelFontWeight!==s.labelFontWeight||next.labelDirection!==s.labelDirection||
        next.nodeStyle!==s.nodeStyle)result.set(id,next);
  }
  return result;
}
