import {isPrototypeLine,prototypeRadius,type PrototypeShape} from "../features/prototype-shapes.ts";

const ns="http://www.w3.org/2000/svg";
/** The tile, drag ghost and sizing overlay share the same silhouette. */
export function prototypeGlyph(entry:PrototypeShape,preview=false){
  const svg=document.createElementNS(ns,"svg"),{width:w,height:h,mode,paint,points}=entry;
  svg.setAttribute("aria-hidden","true");
  svg.setAttribute("viewBox",preview?"0 0 100 100":"-6 -6 "+(w+12)+" "+(h+12));
  svg.setAttribute("preserveAspectRatio",preview?"none":"xMidYMid meet");
  svg.classList.add("prototype-glyph");
  const x=preview?100:w,y=preview?100:h;
  function add(type:string,attrs:Record<string,string|number>,fill="none"){
    const node=document.createElementNS(ns,type);
    for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));
    node.setAttribute("vector-effect","non-scaling-stroke");
    node.setAttribute("fill",fill);
    svg.append(node);
    return node;
  }
  if(isPrototypeLine(entry)){
    const attrs:Record<string,string|number>={d:"M0 12H"+w};
    if(entry.pattern)attrs["stroke-dasharray"]=entry.pattern==="dotted"?".5 3.5":entry.pattern==="dashDot"?"6 3 .5 3":"4 3";
    add("path",attrs);
    if(entry.arrow)add("path",{d:"M"+(w-24)+" -12L"+w+" 12l-24 24"+(entry.arrow==="both"?" M24 -12L0 12l24 24":"")});
    return svg;
  }
  const fill=paint==="filled"||paint==="tint"?"currentColor":"none";
  const polygon=points??(mode==="triangle"?[[50,0],[100,100],[0,100]]:mode==="decision"?[[50,0],[100,50],[50,100],[0,50]]:undefined);
  const body=polygon?add("polygon",{points:polygon.map(([a,b])=>a*x/100+","+b*y/100).join(" ")},fill):
    entry.ellipse?add("ellipse",{cx:x/2,cy:y/2,rx:x/2,ry:y/2},fill):
    add("rect",{width:x,height:y,rx:prototypeRadius(entry,w,h)},fill);
  if(paint==="tint")body.setAttribute("fill-opacity",".2");
  if(paint==="dash")body.setAttribute("stroke-dasharray",preview?"6 5":"3 3");
  if(mode==="polygon")for(const [cx,cy] of points!)add("circle",{cx:cx*x/100,cy:cy*y/100,r:7},"currentColor");
  return svg;
}
