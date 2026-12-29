import {gridPoint,roundWorld,type Point} from "./geometry.ts";

// Versions 2 (round highlighter) and 3 (simulated nib) retain their old geometry.
export const inkVersions={pen:1,pencil:4,fountain:5,brush:6,marker:7,highlighter:8} as const;
export const ROUND_HIGHLIGHTER_VERSION = 2;
export const NOTE_BRUSH_VERSION = 3;
export type InkTool=keyof typeof inkVersions;
export type InkBrushVersion = typeof inkVersions[InkTool] | typeof ROUND_HIGHLIGHTER_VERSION | typeof NOTE_BRUSH_VERSION;
const versions=new Set<InkBrushVersion>([...Object.values(inkVersions),ROUND_HIGHLIGHTER_VERSION,NOTE_BRUSH_VERSION]);
export const MAX_INK_SAMPLES = 16_384;
export const MIN_INK_WIDTH = 0.25;
export const MAX_INK_WIDTH = 128;
export const MAX_INK_COORDINATE = 1_000_000_000;

export type InkSample = readonly [dx: number, dy: number, pressure: number];
export type InkBrush = Readonly<{ color:string; baseWidth:number; brushVersion?:InkBrushVersion }>;
/** The object anchor is editable on the world grid. A subpixel stroke keeps
 * the actual first contact (within half a unit of that anchor) and every
 * subsequent position in world units relative to it. */
export type InkGeometry = InkBrush & Readonly<{
  at:Point; brushVersion:InkBrushVersion; samples:readonly InkSample[]; subpixel?:true;
}>;

export const finiteInkPoint=(point:Point)=>Number.isFinite(point.x)&&Number.isFinite(point.y)&&
  Math.abs(point.x)<=MAX_INK_COORDINATE&&Math.abs(point.y)<=MAX_INK_COORDINATE;

export function validInkBrush(brush:InkBrush):boolean {
  return (brush.brushVersion===undefined||versions.has(brush.brushVersion))&&
    typeof brush.color==="string"&&/^#[0-9a-f]{6}$/i.test(brush.color)&&Number.isFinite(brush.baseWidth)&&brush.baseWidth>=MIN_INK_WIDTH&&brush.baseWidth<=MAX_INK_WIDTH;
}
export function validInkGeometry(value:unknown):value is InkGeometry {
  if(!value||typeof value!=="object")return false;
  const v=value as Partial<InkGeometry>;
  if(v.brushVersion===undefined||!v.at||!finiteInkPoint(v.at)||!validInkBrush(v as InkBrush)||
    (v.subpixel!==undefined&&(v.subpixel!==true||v.brushVersion===NOTE_BRUSH_VERSION))||
    !Array.isArray(v.samples)||v.samples.length<1||v.samples.length>MAX_INK_SAMPLES)return false;
  let first=true;
  for(const s of v.samples){
    if(!Array.isArray(s)||s.length!==3||!s.every(Number.isFinite)||
      !finiteInkPoint({x:s[0]+v.at.x,y:s[1]+v.at.y})||s[2]<0||s[2]>1||
      // Sparse arrays normally cannot enter JSON, but reject them for live validation too.
      !Object.hasOwn(s,0)||!Object.hasOwn(s,1)||!Object.hasOwn(s,2))return false;
    if(first&&(v.subpixel?(Math.abs(s[0])>.5||Math.abs(s[1])>.5):(s[0]!==0||s[1]!==0)))return false;
    first=false;
  }
  return true;
}

/** Bring imported coordinates onto the document's world grid. */
export function gridInk<T extends InkGeometry>(stroke:T):T {
  if(stroke.subpixel){
    const [x,y]=stroke.samples[0],at=gridPoint({x:stroke.at.x+x,y:stroke.at.y+y});
    const samples=stroke.samples.map(([dx,dy,p]):InkSample=>Object.freeze([dx+(stroke.at.x-at.x),dy+(stroke.at.y-at.y),p]));
    return {...stroke,at:Object.freeze(at),samples:Object.freeze(samples)};
  }
  const at=Object.freeze(gridPoint(stroke.at));
  const samples=stroke.samples.map(([x,y,p]):InkSample=>Object.freeze([
    roundWorld(stroke.at.x+x)-at.x,roundWorld(stroke.at.y+y)-at.y,p,
  ]));
  return {...stroke,at,samples:Object.freeze(samples)};
}
