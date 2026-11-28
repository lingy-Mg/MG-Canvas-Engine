import type {ShapeObject} from "../core/document.ts";
import {flowPresets} from "../features/flow.ts";
import {canvasThemes} from "../platform/theme.ts";

type FlowPaint=Pick<ShapeObject,"shape"|"fill"|"stroke"|"strokeWidth">;
const paintKey=({shape,fill,stroke}:FlowPaint)=>`${shape} ${fill.toLowerCase()} ${stroke.toLowerCase()}`;
const process="#7e9acb",decision="#b29261",triangle="#73a799";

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

export function darkFlowPaint(paint:FlowPaint):{fill:string;stroke:string}|undefined{
  if(paint.strokeWidth===0)return;
  const stroke=outlineStrokes.get(paintKey(paint));
  if(stroke)return {fill:canvasThemes.dark.bg,stroke};
}
