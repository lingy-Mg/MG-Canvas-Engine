import {contrastRatio,mixHexColor,labelSurface} from "../platform/theme.ts";

// Output targets independent of the display theme and DPI.
const black="#000000",white="#ffffff",darkestPaper="#dedede";
export const minimumLineMm=.20;
export const smallTypePt=8;

// Adjust as little as possible. Comparing ink against the darkest allowed tint
// keeps it readable even when a shape behind it belongs to another group.
function adjust(color:string,to:string,accept:(sample:string)=>boolean){
  if(accept(color))return color;
  let low=0,high=100;
  while(high-low>1){
    const mid=Math.floor((low+high)/2);
    if(accept(mixHexColor(color,to,mid/100)))high=mid;
    else low=mid;
  }
  return mixHexColor(color,to,high/100);
}
export function paperColor(color:string,role:"fill"|"text"|"line"){
  if(contrastRatio(color,white)===undefined)color=labelSurface(color,"light");
  if(role==="fill")return adjust(color,white,c=>contrastRatio(c,black)!>=contrastRatio(darkestPaper,black)!);
  if(role==="text"&&contrastRatio(color,white)!<1.5)return "#171717";
  return adjust(color,black,c=>contrastRatio(c,darkestPaper)!>=(role==="text"?7:3.5));
}

// A short marker on the top edge differentiates families of tinted cards on
// monochrome printers without changing the dash pattern of any connector.
export function familyMarks(color:string){
  if(!/^#[0-9a-f]{6}$/i.test(color))return 0;
  const hex=parseInt(color.slice(1),16),r=hex>>16,g=(hex>>8)&255,b=hex&255;
  if(Math.max(r,g,b)-Math.min(r,g,b)<8)return 0;
  if(r>g&&r>b)return g-b>(r-b)*.55?5:1;
  if(g>=r&&g>=b)return 2;
  return r>g?4:3;
}

function addMarker(box:SVGRectElement,count:number,mmPerUnit:number){
  const width=box.width.baseVal.value,height=box.height.baseVal.value;
  const space=width-2*box.rx.baseVal.value;
  const span=Math.min(8/mmPerUnit,space*.30);
  const weight=Math.min(1.0/mmPerUnit,height*.09);
  if(!count||span*mmPerUnit<5||weight*mmPerUnit<.45)return;
  // Leave the centre port clear for incoming arrows.
  const start=box.x.baseVal.value+box.rx.baseVal.value+space*.08,top=box.y.baseVal.value;
  const gap=.65/mmPerUnit,bar=(span-(count-1)*gap)/count;
  const mark=document.createElementNS("http://www.w3.org/2000/svg","path");
  mark.setAttribute("d",Array.from({length:count},(_,i)=>
    `M${start+i*(bar+gap)} ${top}h${bar}v${weight}h-${bar}Z`).join(""));
  mark.setAttribute("fill",black);
  mark.classList.add("mono-mark");
  box.after(mark);
}

const visible=(color:string|null):color is string=>!!color&&color!=="transparent"&&color!=="none";

// Apply to detached SVG copies, leaving scene items and clipboard exports intact.
export function preparePaper(svg:SVGSVGElement,mmPerUnit:number){
  svg.querySelector(":scope > rect")?.setAttribute("fill",white);
  const palette=new Map<string,string>();
  function ink(color:string,role:"fill"|"text"|"line"){
    const key=role+color;
    if(!palette.has(key))palette.set(key,paperColor(color,role));
    return palette.get(key)!;
  }
  for(const el of svg.querySelectorAll<SVGElement>("g [stroke],g [fill],g [color]")){
    const fill=el.getAttribute("fill"),stroke=el.getAttribute("stroke"),color=el.getAttribute("color");
    const frame=el.matches("rect[stroke],polygon[stroke],rect[fill]")||visible(fill)&&el.matches("path[stroke],polyline[stroke]");
    const dark=frame&&visible(fill)&&(contrastRatio(fill,white)??1)>=4.5;
    if(visible(color)){
      el.setAttribute("color",ink(color,"text"));
      el.classList.add("paper-text");
    }
    if(visible(fill)&&fill!=="currentColor"){
      const role=frame?"fill":el.matches("text,tspan")?"text":"line";
      el.setAttribute("fill",ink(fill,role));
      el.classList.add(frame?"paper-fill":"paper-ink");
      if(frame&&el instanceof SVGRectElement)addMarker(el,familyMarks(fill),mmPerUnit);
    }
    const width=Number(el.getAttribute("stroke-width")??1);
    const border=frame&&visible(fill)&&fill!==white&&el.matches("rect[stroke],polygon[stroke]");
    if(visible(stroke)&&width>0||border){
      const floor=dark ? .4 : frame ? minimumLineMm : .25;
      const matrix=el.closest<SVGGElement>("g[transform^=matrix]")?.transform.baseVal.getItem(0).matrix;
      const scale=matrix?Math.hypot(matrix.a,matrix.b):1;
      el.setAttribute("stroke-width",String(Math.max(dark?width*1.5:width,floor/(mmPerUnit*scale))));
      el.setAttribute("stroke",ink(dark||!visible(stroke)?fill!:stroke,"line"));
      el.classList.add("paper-stroke");
    }
  }
}

// Get the smallest type on the actual crop. Ignore labels in the same group
// whose bounding boxes lie entirely outside the page.
export function smallestType(svg:SVGSVGElement,mmPerUnit:number){
  const rect=svg.getBoundingClientRect();
  let smallest=Infinity;
  for(const text of svg.querySelectorAll("text")){
    const b=text.getBoundingClientRect();
    if(!text.textContent?.trim()||b.right<=rect.left||b.bottom<=rect.top||b.left>=rect.right||b.top>=rect.bottom)continue;
    const matrix=text.getScreenCTM();
    const scale=matrix?Math.hypot(matrix.c,matrix.d)*svg.viewBox.baseVal.width/rect.width:1;
    smallest=Math.min(smallest,parseFloat(getComputedStyle(text).fontSize)*scale);
  }
  return smallest*mmPerUnit*72/25.4;
}
