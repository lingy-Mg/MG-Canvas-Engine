import {automaticTextColor} from "../core/text-style.ts";
import type {TextPaint} from "../core/text-style.ts";
export type ThemePreference="system"|"light"|"dark";
export type WorkspaceTheme=Exclude<ThemePreference,"system">;
export type CanvasBackground="none"|"dots"|"grid"|"lines"|"cross"|"isometric";
export const THEME_STORAGE_KEY="mg-canvas:workspace-theme";
export function parseTheme(value:unknown):ThemePreference{return value==="light"||value==="system"?value:"dark";}
export function resolveTheme(preference:ThemePreference,prefersDark:boolean):WorkspaceTheme{
  return preference==="system"?(prefersDark?"dark":"light"):preference;
}
export const canvasThemes={
  light:{bg:"#f5f5f6",grid:"#d3d3d8",imageShadow:"rgba(31,48,77,.34)",
    accent:"#b54200",accentMuted:"#976344",accentFill:"#ff600023",hover:"#943a06",handle:"#ffffff",
    guide:"#a93675",spacing:"#545268",valid:"#16745e",invalid:"#b54551",
    ink:"#1d2b43",mutedInk:"#586a84",halo:"#ffffff",table:"#ffffff",tableGrid:"#aab9cf",
    placeholder:"#e7eef8",placeholderBorder:"#b0c0d6",placeholderInk:"#465872"},
  dark:{bg:"#121214",grid:"#323237",imageShadow:"rgba(190,209,235,.34)",
    accent:"#ff914d",accentMuted:"#c78960",accentFill:"#ff600038",hover:"#ffbd90",handle:"#242427",
    guide:"#ed9ac8",spacing:"#bfbcd6",valid:"#74d7ad",invalid:"#f09ca6",
    ink:"#eef3fc",mutedInk:"#a0b0c9",halo:"#a2b5d3",table:"#202a3b",tableGrid:"#586c8a",
    placeholder:"#263348",placeholderBorder:"#627897",placeholderInk:"#c5d4ea"},
} as const;
function rgb(hex:string):number|undefined{
  const spec=/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex)?.[1];
  return spec?Number.parseInt(spec.length===3?[...spec].map(x=>x+x).join(""):spec,16):undefined;
}
function luminance(hex:string):number|undefined{
  const n=rgb(hex);
  if(n===undefined)return;
  const lin=(b:number)=>{const x=b/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;};
  return .2126*lin(n>>16)+.7152*lin((n>>8)&255)+.0722*lin(n&255);
}
export function contrastRatio(fg:string,bg:string):number|undefined{
  const a=luminance(fg),b=luminance(bg);
  return a===undefined||b===undefined?undefined:(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
}
export function contrastInk(background:string):"#000"|"#fff"{
  const lightness=luminance(background);
  if(lightness===undefined)return "#fff";
  const black=(lightness+.05)/.05,white=1.05/(lightness+.05);
  return white>=black?"#fff":"#000";
}

export function mixHexColor(base:string,color:string,weight:number):string{
  const from=rgb(base),to=rgb(color);
  if(from===undefined||to===undefined)return base;
  return "#"+[16,8,0].map(shift=>{
    const a=(from>>shift)&255,b=(to>>shift)&255;
    return Math.round(a+(b-a)*weight).toString(16).padStart(2,"0");
  }).join("");
}

/** Move an opaque color just far enough toward black or white to reach 4.5:1. */
export function paintWithContrast(color:string,against:string):string{
  if((contrastRatio(color,against)??Infinity)>=4.5)return color;
  const endpoint=contrastInk(against);
  let low=0,high=100;
  while(low+1<high){
    const mid=Math.floor((low+high)/2);
    if(contrastRatio(mixHexColor(color,endpoint,mid/100),against)!>=4.5)high=mid;
    else low=mid;
  }
  return mixHexColor(color,endpoint,high/100);
}

/** A dark, opaque connector gets one lighter tint for both the shaft and its heads. */
export function canvasStroke(ink:string,theme:WorkspaceTheme){
  const contrast=contrastRatio(ink,canvasThemes[theme].bg)??Infinity;
  const color=theme==="dark"&&contrast<3?rgb(ink):undefined;
  if(color===undefined)return {contrast,connector:ink};
  const tint=(channel:number)=>Math.round(channel*.55+255*.45).toString(16).padStart(2,"0");
  return {contrast,connector:"#"+tint(color>>16)+tint((color>>8)&255)+tint(color&255)};
}
/** Applies to automatically chosen diagram labels only, never persistent object ink. */
export function autoLabelInk(preferred:string,fill:string):string{
  const score=contrastRatio(preferred,fill);
  if(score===undefined||score>=4.5)return preferred;
  return (contrastRatio("#ffffff",fill)??0)>=(contrastRatio("#000000",fill)??0)?"#ffffff":"#000000";
}

/** Retain a readable palette ink on opaque paper in either workspace. */
export function diagramInk(surface:string,theme:WorkspaceTheme):string{
  const preferred=canvasThemes[theme].ink;
  const contrast=contrastRatio(preferred,surface);
  if(contrast===undefined||contrast>=4.5)return preferred;
  return autoLabelInk(canvasThemes[theme==="light"?"dark":"light"].ink,surface);
}

/** Legacy shape fills may be named CSS colors or translucent. Composite them over the canvas first. */
const surfaces=new Map<string,string>();
let sampler:CanvasRenderingContext2D|null|undefined;
export function labelSurface(fill:string|undefined,theme:WorkspaceTheme):string{
  const bg=canvasThemes[theme].bg;
  if(!fill||fill==="transparent")return bg;
  if(rgb(fill)!==undefined)return fill;
  const key=bg+" "+fill,cached=surfaces.get(key);
  if(cached)return cached;
  if(typeof document==="undefined")return bg;
  if(sampler===undefined){
    const pixel=document.createElement("canvas");pixel.width=pixel.height=1;
    sampler=pixel.getContext("2d",{willReadFrequently:true});
  }
  if(!sampler)return bg;
  sampler.fillStyle=bg;sampler.fillRect(0,0,1,1);sampler.fillStyle=fill;sampler.fillRect(0,0,1,1);
  const data=sampler.getImageData(0,0,1,1)?.data;
  if(!data)return bg;
  const surface="#"+Array.from(data.subarray(0,3),v=>v.toString(16).padStart(2,"0")).join("");
  if(surfaces.size>=256)surfaces.clear();
  surfaces.set(key,surface);return surface;
}
export function standaloneInk(paint:TextPaint,theme:WorkspaceTheme):string{
  if(!automaticTextColor(paint))return paint.color;
  return paint.background?diagramInk(labelSurface(paint.background,theme),theme):canvasThemes[theme].ink;
}
