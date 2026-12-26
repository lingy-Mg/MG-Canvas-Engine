import {contrastRatio} from "../platform/theme.ts";
import {minimumLineMm,paperStroke,smallTypePt,typeGrowth,typeRoom} from "../features/print-detail.ts";

const black="#000000",white="#ffffff";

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
function localScale(el:SVGElement){
  const matrix=el.closest<SVGGElement>("g[transform^=matrix]")?.transform.baseVal.getItem(0).matrix;
  return matrix?Math.hypot(matrix.a,matrix.b):1;
}

function reinforceRule(rule:SVGRectElement,mm:number){
  const vertical=rule.width.baseVal.value<rule.height.baseVal.value;
  const axis=vertical?"x":"y",span=vertical?"width":"height";
  const width=rule[span].baseVal.value,weight=paperStroke(width,mm);
  rule.setAttribute(axis,String(rule[axis].baseVal.value+(width-weight)/2));
  rule.setAttribute(span,String(weight));
}

// Apply to detached SVG copies, leaving scene items and clipboard exports intact.
export function preparePaper(svg:SVGSVGElement,mmPerUnit:number,enhance=false,prefix="paper-"){
  svg.setAttribute("text-rendering","geometricPrecision");
  svg.querySelector(":scope > rect")?.setAttribute("fill",white);
  for(const el of svg.querySelectorAll<SVGElement>("g [stroke],g [fill],g [color]")){
    const fill=el.getAttribute("fill"),stroke=el.getAttribute("stroke"),color=el.getAttribute("color");
    if(stroke==="transparent")el.setAttribute("stroke","none");
    const mm=mmPerUnit*localScale(el);
    const role=el.dataset.paperRole??el.parentElement?.dataset.paperRole;
    // A calendar separator is a filled sliver. A progress value is a solid
    // bar. Turning either into an outlined card would erase its meaning.
    if((role==="value"||role==="grid")&&visible(fill)){
      if(role==="grid"&&el instanceof SVGRectElement)reinforceRule(el,mm);
      el.classList.add("paper-ink");
      if(visible(stroke)&&Number(el.getAttribute("stroke-width"))>0){
        el.setAttribute("stroke-width",String(paperStroke(Number(el.getAttribute("stroke-width")),mm)));
        el.classList.add("paper-stroke");
      }
      continue;
    }
    if(role==="weekend"&&el instanceof SVGRectElement){
      // A border around the whole tinted column doubles the grid lines.
      // Mark only its top edge, even on narrow daily Gantt columns.
      el.classList.add("paper-fill");
      const bar=document.createElementNS("http://www.w3.org/2000/svg","rect");
      const w=el.width.baseVal.value,span=Math.min(w*.64,5/mm);
      bar.setAttribute("x",String(el.x.baseVal.value+(w-span)/2));
      bar.setAttribute("y",String(el.y.baseVal.value));
      bar.setAttribute("width",String(span));
      bar.setAttribute("height",String(.48/mm));
      bar.setAttribute("fill",black);bar.classList.add("mono-weekend");
      el.after(bar);
      continue;
    }
    if(role==="guide"||role==="disabled")el.style.setProperty("--guide-dash",.28/mm+" "+.85/mm);
    if(role==="track"){
      el.classList.add("paper-track");
      el.style.setProperty("--track-dash",.35/mm+" "+.8/mm);
    }
    const frame=el.matches("rect[stroke],polygon[stroke],rect[fill]")||visible(fill)&&el.matches("path[stroke],polyline[stroke]");
    const dark=frame&&visible(fill)&&(contrastRatio(fill,white)??1)>=4.5;
    if(visible(color)){
      el.classList.add("paper-text");
    }
    if(visible(fill)&&fill!=="currentColor"){
      el.classList.add(frame?"paper-fill":"paper-ink");
      if(frame&&el instanceof SVGRectElement)addMarker(el,familyMarks(fill),mm);
    }
    const width=Number(el.getAttribute("stroke-width")??1);
    const border=frame&&visible(fill)&&fill!==white&&el.matches("rect[stroke],polygon[stroke]");
    // A borderless tinted panel only needs the outline when its fill is
    // replaced with white. Keep its original color view borderless.
    if(border&&width===0)el.setAttribute("stroke","none");
    if(visible(stroke)&&width>0||border){
      const floor=frame||role==="grid"||role==="guide" ? minimumLineMm : .25;
      // Formula paths have their own nested coordinate systems. Never apply
      // a world-space hairline directly to font outlines.
      const formula=el.closest("[data-paper-math]");
      const adjusted=enhance&&el.matches("rect,polygon")?paperStroke(width,mm,floor):width;
      if(!formula){
        const weight=Math.max(adjusted,floor/mm);
        el.setAttribute("stroke-width",String(weight));
        if(dark||role==="active"){
          el.classList.add("paper-dark");
          el.style.setProperty("--mono-width",String(Math.max(weight,width*1.5,(role==="active"?.55:.4)/mm)));
        }
      }
      el.classList.add("paper-stroke");
    }
  }
  highlightHatching(svg,mmPerUnit,prefix);
  if(enhance)for(const rule of svg.querySelectorAll<SVGRectElement>("g[fill=currentColor] > rect:not([rx]),[data-paper-row] > rect"))
    reinforceRule(rule,mmPerUnit);
}

// A highlighter consists of many overlapping discs. Stroking each disc
// obscures text. Clip a single vector hatch to the original ink instead.
// Chrome can rasterize an SVG pattern at screen resolution when printing.
function highlightHatching(svg:SVGSVGElement,mm:number,prefix:string){
  const paths=svg.querySelectorAll<SVGPathElement>('[data-paper-role="highlight"] > path');
  if(!paths.length)return;
  const ns="http://www.w3.org/2000/svg",defs=document.createElementNS(ns,"defs");
  const hatch=document.createElementNS(ns,"path");
  hatch.id=prefix+"hatch";
  const {x,y,width,height}=svg.viewBox.baseVal;
  // Align both the diagonal and its 1 mm dash cycle in world coordinates
  // so the same mark has matching ink in the overlap of adjacent tiles.
  const period=1/(mm*Math.SQRT2),top=Math.floor(y/period)*period,span=height+(y-top);
  const pitch=Math.max(2.8/mm,(width+span)/1800),start=Math.floor((x+top)/pitch);
  const lines=[];
  for(let i=0;i<=Math.ceil((width+span)/pitch)+1;i++){
    lines.push(`M ${(start+i)*pitch-top} ${top} l ${-span} ${span}`);
  }
  hatch.setAttribute("d",lines.join(" "));
  hatch.setAttribute("fill","none");hatch.setAttribute("stroke",black);
  hatch.setAttribute("stroke-width",String(minimumLineMm/mm));
  hatch.setAttribute("stroke-dasharray",.35/mm+" "+.65/mm);
  defs.append(hatch);
  paths.forEach((path,i)=>{
    const clip=document.createElementNS(ns,"clipPath"),outline=document.createElementNS(ns,"path");
    clip.id=prefix+"marker-"+i;
    outline.setAttribute("d",path.getAttribute("d")!);clip.append(outline);defs.append(clip);
    const use=document.createElementNS(ns,"use");
    use.setAttribute("href","#"+hatch.id);
    use.setAttribute("clip-path","url(#"+clip.id+")");
    path.after(use);
  });
  svg.prepend(defs);
}

// Measure in the original local space, before rotation and before clipping to
// this sheet. Adjacent sheets must paint the very same type across their seam.
// Collect reads before writes so a large table only needs one layout pass.
export function fitPaperType(host:HTMLElement,mmPerUnit:number,enhance:boolean){
  const changes:(()=>void)[]=[];
  for(const el of host.querySelectorAll<SVGGraphicsElement>("[data-paper-box],[data-paper-row],[data-paper-width],[data-paper-caption]")){
    const {paperBox,paperRow,paperWidth}=el.dataset;
    if(!enhance&&!paperWidth)continue;
    const row=paperRow?.split(" ");
    const size=row?Number(row[2]):parseFloat(getComputedStyle(el).fontSize);
    const pt=size*mmPerUnit*localScale(el)*72/25.4;
    if(!paperWidth&&pt>=smallTypePt)continue;
    const b=el.getBBox();
    if(!b.width||!b.height)continue;
    let x=b.x+b.width/2,y=b.y+b.height/2,roomX=1,roomY=1,cap=1.35;
    if(paperBox||row){
      let [left,top,width,height,ax,ay]=(paperBox??"").split(" ").map(Number);
      if(row){
        // Leave the neighbouring line, list marker and inline media intact.
        left=0;top=0;width=Number(row[0]);height=Number(row[1]);
        ax=Number(row[3]);ay=.5;cap=1.10;
        const prev=el.previousElementSibling,next=el.nextElementSibling;
        if(prev instanceof SVGGElement&&prev.hasAttribute("data-paper-row")){
          const above=prev.getBBox();
          top=(above.y+above.height+b.y)/2;
        }
        if(next instanceof SVGGElement&&next.hasAttribute("data-paper-row"))
          height=Math.min(height,(b.y+b.height+next.getBBox().y)/2);
        height-=top;
      }
      const across=typeRoom(b.x,b.width,left,left+width,ax);
      const down=typeRoom(b.y,b.height,top,top+height,ay);
      x=across.anchor;y=down.anchor;roomX=across.limit;roomY=down.limit;
    }else{
      // Standalone captions have no free line box. A connector label owns
      // only the two units of clearance reserved by connectorLabelBounds.
      const max=Number(paperWidth);
      if(max>0&&el instanceof SVGTextElement&&el.getComputedTextLength()>max){
        changes.push(()=>{el.setAttribute("textLength",String(max));el.setAttribute("lengthAdjust","spacingAndGlyphs");});
        continue;
      }
      x=Number(el.getAttribute("x"));y=Number(el.getAttribute("y"));
      roomX=max>0?max/b.width:1+2/b.width;
      roomY=max>0?1.08:1+3/b.height;
      cap=1.12;
    }
    const scale=typeGrowth(pt,roomX,roomY,cap);
    if(enhance&&scale>1.001)changes.push(()=>{
      el.setAttribute("transform",`translate(${x} ${y}) scale(${scale}) translate(${-x} ${-y})`);
      el.dataset.paperScale=String(scale);
    });
  }
  for(const change of changes)change();

  // Mask the timeline only under the final text, including the transform
  // applied above. Painting an SVG stroke on glyphs would outline the type
  // in the PDF and can make it impossible to search.
  const captions=Array.from(host.querySelectorAll<SVGTextElement>('[data-paper-role="caption"] text'),
    el=>({el,box:el.getBBox(),pad:.25/(mmPerUnit*localScale(el))}));
  for(const {el,box,pad} of captions){
    const bg=document.createElementNS("http://www.w3.org/2000/svg","rect");
    bg.setAttribute("fill",white);
    bg.setAttribute("x",String(box.x-pad));bg.setAttribute("y",String(box.y));
    bg.setAttribute("width",String(box.width+2*pad));bg.setAttribute("height",String(box.height));
    if(el.hasAttribute("transform"))bg.setAttribute("transform",el.getAttribute("transform")!);
    el.before(bg);
  }
}

// Get the smallest type on the actual crop. Ignore labels in the same group
// whose bounding boxes lie entirely outside the page.
export function paperTypeSizes(svg:SVGSVGElement,mmPerUnit:number){
  const rect=svg.getBoundingClientRect();
  const root=svg.getScreenCTM(),unit=root?Math.hypot(root.c,root.d):1;
  let smallest=Infinity,original=Infinity;
  for(const text of svg.querySelectorAll("text")){
    const b=text.getBoundingClientRect();
    if(!text.textContent?.trim()||b.right<=rect.left||b.bottom<=rect.top||b.left>=rect.right||b.top>=rect.bottom)continue;
    const matrix=text.getScreenCTM();
    const scale=matrix&&unit?Math.hypot(matrix.c,matrix.d)/unit:1;
    const pt=parseFloat(getComputedStyle(text).fontSize)*scale*mmPerUnit*72/25.4;
    const growth=Number(text.closest<SVGElement>("[data-paper-scale]")?.dataset.paperScale??1);
    smallest=Math.min(smallest,pt);original=Math.min(original,pt/growth);
  }
  // A control has a fixed field layout. Measure its actual type for the
  // tiling suggestion instead of enlarging individual labels inside it.
  for(const el of svg.querySelectorAll<HTMLElement>(".paper-control .mc-widget *")){
    if(!(el instanceof HTMLElement)||el.matches("option,progress"))continue;
    const field=el.matches("textarea,select,input:not([type=checkbox],[type=radio],[type=color],[type=range])");
    if(!field&&!Array.from(el.childNodes).some(n=>n.nodeType===Node.TEXT_NODE&&n.textContent?.trim()))continue;
    const b=el.getBoundingClientRect();
    if(!b.width||!b.height||b.right<=rect.left||b.bottom<=rect.top||b.left>=rect.right||b.top>=rect.bottom)continue;
    const pt=parseFloat(getComputedStyle(el).fontSize)*mmPerUnit*72/25.4;
    smallest=Math.min(smallest,pt);original=Math.min(original,pt);
  }
  return {smallest,original};
}
