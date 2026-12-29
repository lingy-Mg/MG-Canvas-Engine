import {DEFAULT_SHAPE_STROKE} from "../core/document.ts";
import {contrastInk} from "../platform/theme.ts";
import {defaultFont,textFallback} from "../platform/text-metrics.ts";
import {estimatedTextWidth} from "../features/text-layout.ts";
import type {DrawingRole,Primitive} from "../scene/board.ts";
import type {Frame,Line} from "./drawing-theme.ts";

// Each branch has a line, a primary fill and a lighter secondary fill.
type Branch=readonly [string,string,string];
export type DrawingPalette=Readonly<{
  finish?:(p:DrawingPalette,role:DrawingRole,item:PaintedItem,source:Primitive)=>PaintedItem;
  id:string;paper:string;grid:string;dots?:"none"|"grid";card:string;ink:string;muted:string;rule:string;
  root:string;onRoot:string;note:string;accent:string;onAccent:string;branches:readonly Branch[];
  // Mix treatments independently of the token and of the path-generating pen.
  outline:"standard"|"flat"|"tinted"|"fine"|"bold";corners?:"tight"|"soft"|"square";
  solidBranchInk?:string;cardStripe?:boolean;
  elbows?:boolean;leaves?:"plain"|"underline";highlighter?:boolean;
  heading?:string;headingRule?:string;tape?:string;noteBorder?:string;
  section:{fill:string;stroke?:string;dashed?:boolean};
  calendar?:{band?:boolean;weekend?:string;accent?:string};
}>;

export const press:DrawingPalette={
  id:"press",paper:"#ffffff",grid:"#dddddd",dots:"none",card:"#ffffff",ink:"#161616",muted:"#414141",rule:"#cccccc",
  root:"#141414",onRoot:"#ffffff",note:"#ffffff",accent:"#161616",onAccent:"#ffffff",
  branches:[["#161616","#ffffff","#ffffff"]],
  outline:"standard",corners:"tight",elbows:true,leaves:"plain",
  section:{fill:"#00000006"},calendar:{band:true,weekend:"#f6f6f6"},
  heading:'STZhongsong, "Songti SC", SimSun, '+textFallback,
};
export const block:DrawingPalette={
  id:"block",paper:"#f6f8fc",grid:"#d8e1ee",card:"#ffffff",ink:"#1e2c48",muted:"#526079",rule:"#c5d2e4",
  root:"#244592",onRoot:"#ffffff",note:"#fff3cf",accent:"#b94919",onAccent:"#ffffff",
  outline:"tinted",corners:"square",elbows:true,solidBranchInk:"#ffffff",cardStripe:true,
  section:{fill:"#e9eff98c",stroke:"#7795cc"},calendar:{band:true,weekend:"#f0f4fa"},
  branches:[["#08786e","#c6eee6","#eefaf8"],["#b74922","#ffe2ce","#fff5ec"],
    ["#325fc2","#d9e7ff","#eef4ff"],["#7450ae","#e7ddfa","#f6f2ff"]],
};
export const mist:DrawingPalette={
  id:"mist",paper:"#f6f7fa",grid:"#dce2ec",card:"#ffffff",ink:"#25364d",muted:"#53667d",rule:"#dce4ef",
  root:"#344775",onRoot:"#ffffff",note:"#fff0b9",accent:"#506aa4",onAccent:"#ffffff",
  outline:"flat",corners:"soft",tape:"#d0d9fbde",section:{fill:"#edf0f97f",stroke:"#bcc8e1"},
  branches:[["#276f67","#bde7dc","#e2f3ee"],["#9f533a","#ffd7c0","#ffede1"],
    ["#485e99","#d0dbff","#e2eaff"],["#78528d","#e0cdef","#f0e6f9"]],
};
export const blueprint:DrawingPalette={
  id:"blueprint",paper:"#122f54",grid:"#2b5078",dots:"grid",card:"#16385f",ink:"#edf8ff",muted:"#bad8f6",rule:"#375a80",
  root:"#a0edff",onRoot:"#0a2f54",note:"#153960",accent:"#ffce83",onAccent:"#0a2f54",
  outline:"tinted",elbows:true,section:{fill:"#21508240",dashed:true},calendar:{weekend:"#1a3e67"},
  branches:[["#82edff","#154968","#122f54"],["#ffc779","#3d4451","#122f54"],
    ["#b2cfff","#203e68","#122f54"],["#a3f7cc","#124c55","#122f54"]],
};
export const ink:DrawingPalette={
  id:"ink",paper:"#fffdf7",grid:"#e5e1d6",dots:"none",card:"#fffef8",ink:"#273342",muted:"#535963",rule:"#d8d6cc",
  root:"#d4e4ef",onRoot:"#203041",note:"#fff0bd",accent:"#ad4e31",onAccent:"#fffdf7",
  outline:"fine",leaves:"underline",headingRule:"#ea835b",tape:"#c8d3bbdf",noteBorder:"#d6b67d",
  section:{fill:"#89754808",dashed:true},
  branches:[["#2c7564","#d4ead9","#ebf5ea"],["#ad4e31","#ffe3c7","#fff3e5"],
    ["#41658c","#dae8f6","#edf4fb"],["#775085","#eadcf2","#f8f2fb"]],
  heading:'STXingkai, "Xingkai SC", KaiTi, STKaiti, "Kaiti SC", '+textFallback,
};
export const marker:DrawingPalette={
  id:"marker",paper:"#fffefa",grid:"#dfded9",card:"#fffefa",ink:"#1c2530",muted:"#424b53",rule:"#d9d9ce",
  root:"#ffe663",onRoot:"#1c2530",note:"#fff08a",accent:"#ffb79c",onAccent:"#1c2530",
  outline:"bold",highlighter:true,tape:"#acdbe1d9",section:{fill:"#89754808"},calendar:{accent:"#c44527"},
  branches:[["#208576","#96efd7","#c8f9e8"],["#d15340","#ffb79c","#ffd9c7"],
    ["#336798","#9fdaff","#d4efff"],["#94538e","#f9bde9","#ffe3f7"]],
};

/** Small accent details are described once in local coordinates. No fonts,
 * markup or paint strings from the document are interpolated into paths. */
export type AccentMark=Readonly<{path:string;fill:string;strokeWidth?:number}>;
export type PaintedItem=Primitive&Readonly<{mark?:AccentMark;hatchInk?:string;bullet?:string;letterScale?:number;dashed?:boolean;face?:string}>;

function swash(x:number,y:number,w:number,h:number,fill:string):AccentMark{
  const r=x+w,b=y+h,k=Math.min(5,w*.06,h*.45);
  const a=Math.min(2,h*.2);
  return {fill,path:`M${x+k} ${y+a} Q${x+w*.39} ${y-a} ${r} ${y-a*.65} l${-k} ${h*.55} l${k*.66} ${-a} L${r-k} ${b-a*.5} Q${x+w*.68} ${b-a*1.5} ${x} ${b+a} l${k} ${-h*.36} h${-k*.8}Z`};
}
function tape(width:number,fill:string):AccentMark{
  const x=width*.37,r=width-x;
  return {fill,path:`M${x} 4L${r} 0l-2 3 1 2 -2 3 1 3L${x-2} 15l2-3 -2-2 3-3Z`};
}
function leafMark(item:Frame,fill:string,underline:boolean):AccentMark|undefined{
  const {width:w,height:h}=item.box;
  const y=h-Math.min(12,h*.2),edge=item.topicSide==="left"?w:0;
  const rule=underline?`M4 ${y}Q${w/2} ${y-1} ${w-4} ${y}v1.4Q${w/2} ${y+.8} 4 ${y+1.5}Z`:"";
  const dot=item.topicSide?`M${edge-2.7} ${h/2}a2.7 2.7 0 1 0 5.4 0a2.7 2.7 0 1 0 -5.4 0Z`:"";
  if(rule||dot)return {fill,path:rule+dot};
}
function groupColor(p:DrawingPalette,item:Primitive){
  return p.branches[Math.max(0,item.branch??0)%p.branches.length];
}
function shapeIndex(fill:string){
  // Group authored colors by hue, so like-colored nodes stay related.
  if(!/^#[\da-f]{6}$/i.test(fill))return 2;
  const n=parseInt(fill.slice(1),16),r=n>>16,g=(n>>8)&255,b=n&255;
  if(Math.max(r,g,b)-Math.min(r,g,b)<16)return 2;
  if(r>g&&b>g)return 3;
  return r>g&&r>b?1:g>=b?0:2;
}
const strong=(fill?:string)=>!!fill&&/^#([\da-f]{3}|[\da-f]{6})$/i.test(fill)&&contrastInk(fill)==="#fff";
function calendarColor(p:DrawingPalette,part:Primitive["calendarTone"]){
  switch(part){
    case "sheet":case "paper":return p.card;
    case "heading":case "navigation":return p.calendar?.band?p.onRoot:p.outline==="tinted"?p.root:p.ink;
    case "edge":return p.rule;
    case "accent":case "holiday":return p.calendar?.accent??p.accent;
    case "onAccent":return p.calendar?.accent?p.card:p.onAccent;
    case "weekend":case "done":return p.calendar?.weekend??p.paper;
    case "muted":return p.muted;
    case "tag":return p.branches[0][2];
    default:return p.ink;
  }
}
function frame(p:DrawingPalette,role:DrawingRole,item:Frame):PaintedItem{
  const {width:w,height:h}=item.box,small=Math.min(w,h),depth=item.topicDepth;
  const clear=item.fill==="transparent";
  const flat=p.outline==="flat",tinted=p.outline==="tinted",border=tinted?p.root:flat?p.rule:p.ink;
  const [tone,primary,secondary]=role==="shape"?p.branches[shapeIndex(item.fill)%p.branches.length]:groupColor(p,item);
  let fill=p.card,stroke=p.ink,weight=item.strokeWidth??DEFAULT_SHAPE_STROKE,radius=item.radius;
  let mark:AccentMark|undefined,dashed=!!item.dashed;
  const pill=radius>=small*.45;
  function finish(){
    if(p.corners==="square"&&item.calendarTone!=="accent"&&!(role==="shape"&&clear&&radius>=small/2))radius=0;
    if(clear){fill="transparent";mark=undefined;}
    if(weight&&p.outline==="bold")weight=Math.max(weight,Math.min(2.35,small*.13));
    if(weight&&p.outline==="fine")weight*=.84;
    if(item.stroke==="transparent"&&!item.rule)stroke="transparent";
  }
  function calendar(){
    fill=calendarColor(p,item.calendarTone);
    stroke=border;
    if(item.calendarTone==="weekend")radius=Math.min(14,small/2);
    if(item.calendarHeader){
      const head=item.calendarHeader;
      if(p.calendar?.band)mark={fill:p.root,path:p.corners==="square"?`M0 0H${w}V${head}H0Z`:`M0 4Q0 0 4 0H${w-4}Q${w} 0 ${w} 4V${head}H0Z`};
      else if(p.highlighter)mark=swash(13,head*.61,Math.min(125,w*.4),head*.21,p.accent);
    }
    if(!weight)stroke="transparent";
  }
  function note(){
    const sticky=role==="sticky";
    fill=sticky?p.note:p.card;
    stroke=sticky?p.noteBorder??(tinted?p.accent:border):border;
    if(!clear&&sticky&&w>62&&h>42&&p.tape)mark=tape(w,p.tape);
    if(p.cardStripe&&w>30&&h>30)mark={fill:stroke,path:`M0 0H${w}V4H0Z`};
  }
  function topic(depth:number){
    fill=depth===0?p.root:depth===1?p.solidBranchInk?tone:primary:secondary;
    stroke=depth===0?(tinted?p.root:p.ink):tone;
    if(flat&&!clear&&!item.underline){
      weight=0;
      if(depth===1&&radius)radius=h/2;
    }else if(p.leaves&&depth>=2&&!item.underline){
      fill=p.paper;weight=0;
      mark=leafMark(item,tone,p.leaves==="underline");
    }else if(p.highlighter){
      stroke=p.ink;fill=p.card;
      if(!clear&&!item.underline){
        if(depth>0)weight=0;
        const top=depth===0 ? .45 : depth===1 ? .16 : .5;
        const span=depth===0 ? .29 : depth===1 ? .68 : .24;
        mark=swash(3,h*top,w-6,h*span,depth?primary:p.root);
      }
    }
  }
  function shape(){
    const emphasis=strong(item.fill);
    fill=emphasis?p.root:p.highlighter?p.card:primary;
    stroke=tinted?(emphasis?p.root:tone):p.ink;
    if(flat&&!clear&&!dashed)weight=0;
    if(p.highlighter&&!emphasis&&!clear&&small>18){
      const inset=item.shape==="rect" ? .1 : .26;
      mark=swash(w*inset,h*.54,w*(1-2*inset),h*.2,primary);
    }
  }
  if(!pill&&radius>0)radius=p.corners==="tight"?Math.min(radius,4):p.corners==="soft"?Math.min(small*.42,radius+7):radius;
  if(role==="calendar"){
    calendar();
  }else if(role==="section"){
    stroke=p.section.stroke??border;
    fill=p.section.fill;
    dashed=!!p.section.dashed;
  }else if(role==="card"||role==="sticky"){
    note();
  }else if(role==="mindmap"&&item.summaryId!==undefined){
    fill=item.decoration?p.ink:p.card;stroke=p.ink;
  }else if(role==="mindmap"&&depth!==undefined){
    topic(depth);
  }else if(role==="shape"){
    shape();
  }else{
    fill=primary;stroke=tone;
  }
  finish();
  return {...item,fill,stroke,strokeWidth:weight,radius,darkFill:undefined,darkStroke:undefined,darkStrokeWidth:undefined,mark,dashed};
}

function path(p:DrawingPalette,role:DrawingRole,item:Line):Line{
  const [tone]=groupColor(p,item);
  const color=role==="calendar"?calendarColor(p,item.calendarTone):role==="section"?p.rule:
    role==="mindmap"&&item.topicDepth!==undefined?(item.topicDepth?p.ink:p.onRoot):
    role==="mindmap"&&!p.highlighter?tone:p.outline==="tinted"||p.outline==="flat"?p.root:p.ink;
  const fill=item.fill&&item.fill!=="transparent"?(item.fill===item.color?color:p.branches[0][1]):item.fill;
  const base={...item,fill,color,darkColor:color};
  // Only a plain mind-map cubic can take an elbow. Authored connector routes,
  // underlined junctions, vector controls and arrows retain their exact ends.
  if(p.elbows&&role==="mindmap"&&item.curved&&!item.junction&&!item.segments&&item.points.length===4){
    const [a,b,,d]=item.points,x=(a.x+d.x)/2,y=(a.y+d.y)/2;
    const vertical=Math.abs(b.y-a.y)>Math.abs(b.x-a.x);
    return {...base,curved:false,points:vertical?[a,{x:a.x,y},{x:d.x,y},d]:[a,{x,y:a.y},{x,y:d.y},d]};
  }
  return base;
}

function labelPalette(p:DrawingPalette,role:DrawingRole,item:Extract<Primitive,{kind:"text"|"nodeLabel"}>):PaintedItem{
  let color=role==="calendar"?calendarColor(p,item.calendarTone):role==="section"&&p.outline==="tinted"?p.root:p.ink;
  if(role==="mindmap"){
    if(item.shapeFill==="transparent")color=p.ink;
    else if(item.topicDepth===0)color=p.onRoot;
    else if(item.topicDepth===1&&p.solidBranchInk)color=p.solidBranchInk;
    else if(item.topicDepth&&((p.outline==="flat"&&item.topicDepth>=2)||(p.outline==="tinted"&&item.topicDepth===1)))color=groupColor(p,item)[0];
  }
  if(item.kind==="nodeLabel"){
    if(role==="shape"&&strong(item.labelFill??item.shapeFill))color=p.onRoot;
    return {...item,color,darkColor:color,labelFill:undefined};
  }
  return {...item,color,darkColor:color};
}

function applyPalette(p:DrawingPalette,role:DrawingRole,item:Primitive):PaintedItem{
  if(item.kind==="box")return frame(p,role,item);
  if(item.kind==="path")return path(p,role,item);
  if(item.kind==="text"||item.kind==="nodeLabel")return labelPalette(p,role,item);
  if(item.kind==="textBlock"){
    const heading=item.fontSize>=24;
    let mark:AccentMark|undefined;
    if(heading&&(p.highlighter||p.headingRule)&&item.lines[0]){
      const size=item.fontSize,w=Math.min(item.box.width,estimatedTextWidth(item.lines[0],size));
      const x=item.textAlign==="center"?(item.box.width-w)/2:item.textAlign==="right"?item.box.width-w:0;
      mark=swash(x,size*(p.headingRule?1.16:.84),w,size*(p.headingRule ? .06 : .34),p.headingRule??p.root);
    }
    return {...item,color:p.ink,colorMode:"custom",background:textBackground(p,item.background),
      face:heading?p.heading:undefined,mark};
  }
  return item;
}

export function textBackground(p:DrawingPalette|undefined,background?:string){
  return p&&background&&background!=="transparent"?p.branches[0][1]:background;
}

// One cached result per visible primitive, shared by the main canvas, raster
// layers and SVG. Switching between many styles doesn't multiply retained data.
const paints=new WeakMap<Primitive,{palette:DrawingPalette;role:DrawingRole;item:PaintedItem;custom:boolean}>();
export function paintedItem(palette:DrawingPalette,role:DrawingRole,source:Primitive):PaintedItem{
  const old=paints.get(source);
  const custom=!!palette.finish&&defaultFont()!=="system-sans";
  if(old?.palette===palette&&old.role===role&&old.custom===custom)return old.item;
  const base=applyPalette(palette,role,source);
  const item=palette.finish?palette.finish(palette,role,base,source):base;
  paints.set(source,{palette,role,item,custom});
  return item;
}
