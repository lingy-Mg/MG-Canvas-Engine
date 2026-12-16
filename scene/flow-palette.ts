import {DEFAULT_SHAPE_STROKE,type ShapeObject} from "../core/document.ts";
import {flowPresets} from "../features/flow.ts";
import {canvasThemes,labelSurface,mixHexColor,paintWithContrast} from "../platform/theme.ts";

type FlowPaint=Pick<ShapeObject,"shape"|"fill"|"stroke"|"strokeWidth"|"nodeStyle">;
const paintKey=({shape,fill,stroke}:FlowPaint)=>`${shape} ${fill.toLowerCase()} ${stroke.toLowerCase()}`;
const process="#7e9acb",decision="#b29261",triangle="#73a799";
const outlineByShape={rect:process,diamond:decision,triangle};

// Documents store literal colors, including the original presets and demo decision node.
const outlineStrokes=new Map([
  [paintKey(flowPresets.process),process],
  [paintKey(flowPresets.decision),decision],
  [paintKey(flowPresets.triangle),triangle],
  // Imported circles and stadiums use rounded rectangles and the same teal preset.
  [paintKey({...flowPresets.triangle,shape:"rect"}),triangle],
  ["rect #edf4ff #5d8fed",process],
  ["diamond #fff5e6 #d78e33",decision],
  ["diamond #fff5e6 #ebad54",decision],
  ["triangle #e8f7f2 #459983",triangle],
  ["rect #e8f7f2 #459983",triangle],
]);

export function darkFlowPaint(paint:FlowPaint):{fill:string;stroke:string;strokeWidth?:number}{
  if(paint.nodeStyle?.keepFill)return {fill:paint.fill,stroke:paint.stroke};
  if(paint.fill.trim().toLowerCase()==="transparent")return {fill:"transparent",stroke:paint.stroke};
  const {bg}=canvasThemes.dark;
  if(paint.strokeWidth!==0){
    const preset=outlineStrokes.get(paintKey(paint));
    if(preset)return {fill:bg,stroke:preset};
    const stroke=labelSurface(paint.stroke,"dark");
    if(stroke.toLowerCase()!==bg)return {fill:bg,stroke:paintWithContrast(stroke,bg)};
  }
  const fill=labelSurface(paint.fill,"dark");
  const stroke=fill.toLowerCase()===bg?outlineByShape[paint.shape]:paintWithContrast(mixHexColor(bg,fill,.55),bg);
  return {fill:bg,stroke,strokeWidth:DEFAULT_SHAPE_STROKE};
}
