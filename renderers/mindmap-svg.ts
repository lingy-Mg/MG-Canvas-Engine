import {topicPlacement} from "../scene/topic-placement.ts";
import {DEFAULT_SHAPE_STROKE} from "../core/document.ts";
import type {Box,Point,Rect} from "../core/geometry.ts";
import {fontChoice,standaloneFont,topicMeasureContext} from "../platform/text-metrics.ts";
import {canvasThemes,contrastInk,standaloneInk} from "../platform/theme.ts";
import {darkJsonInk} from "../features/json-layout.ts";
import {cardInk} from "../features/card-content.ts";
import {foldPill} from "../features/mindmap-fold.ts";
import {inkSegmentHull,type InkPoint} from "../features/ink.ts";
import {highlightDashes} from "../features/print-highlight.ts";
import {minimumLineMm,smallTypePt} from "../features/print-detail.ts";
import {printInkPath,inkOutside} from "./print-ink.ts";
import {printLineRuns,printRows} from "../features/print-layout.ts";
import {graphite,inkRibbons,pigment} from "./ink-material.ts";
import type {DrawGroup,Primitive,Scene} from "../scene/board.ts";
import {NodeLabelPainter} from "./canvas2d/node-text.ts";
import {notePalette,noteSymbol} from "./canvas2d/note-card.ts";
import {dashLengths,outlineDash} from "./canvas2d/connector.ts";
import {topicBranchProfile,traceBranchTaper} from "./topic-branch.ts";
import {drawingTheme,hatchOpacity,letteredFont,lettering,penVariant,type DrawingPen,type Frame,type PenPath} from "./drawing-theme.ts";
import type {DrawingRole} from "../scene/board.ts";
import {paintedItem,type AccentMark,type PaintedItem} from "./drawing-palette.ts";
import {handFamilies,runningHand,installedWriting} from "../platform/handwriting.ts";

const entities:Record<string,string>={"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"};
export const svgText=(text:string)=>text.toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,"\ufffd")
  .replace(/[&<>"]/g,ch=>entities[ch]);
const coordinate=(n:number)=>Number(n.toFixed(4));
const point=({x,y}:Point)=>`${coordinate(x)} ${coordinate(y)}`;
// Legacy boards allow arbitrary strings for canvas colors. SVG paint also
// accepts external references, which must never be carried into the file.
const paint=(value:string)=>/^(?:#[a-f\d]{3,8}|[a-z]+|(?:rgba?|hsla?|hwb)\([\d\s.,%+\-/a-z]+\))$/i.test(value.trim())?value.trim():"none";

function svgFamily(family?:import("../core/text-style.ts").TextFamily,stack?:string){
  return stack||family?' font-family="'+svgText(stack??fontChoice(family).stack)+'"':"";
}
function pathData(trace:(path:PenPath)=>void){
  const commands:string[]=[];
  const xy=(x:number,y:number)=>coordinate(x)+" "+coordinate(y);
  trace({
    moveTo:(x,y)=>commands.push("M "+xy(x,y)),
    lineTo:(x,y)=>commands.push("L "+xy(x,y)),
    bezierCurveTo:(a,b,c,d,x,y)=>commands.push("C "+xy(a,b)+" "+xy(c,d)+" "+xy(x,y)),
    closePath:()=>commands.push("Z"),
  });
  return commands.join(" ");
}
const outlineAttr=(width:number)=>` stroke-dasharray="${outlineDash(width).map(coordinate).join(" ")}"`;
function svgArrow(item:Extract<Primitive,{kind:"path"}>,style:string,color:string,route:string|undefined,heads:string|undefined,view:Rect|undefined,mm:number){
  const shaft=item.arrows?.shaft??item.points,dash=dashLengths(shaft,item.width,item.linePattern);
  const pattern=dash?.map(coordinate);
  const period=pattern?.reduce((sum,v)=>sum+v,0);
  const attrs=style+(pattern?` stroke-dasharray="${pattern.join(" ")}"`:"")+
    ` stroke-linecap="${item.arrows&&!dash?"butt":"round"}" stroke-linejoin="round"/>`;
  const body=route?`<path d="${route}" ${attrs}`:view&&period?
    printLineRuns(shaft,view,Math.max(item.width,1/mm)).map(run=>
      `<polyline points="${run.points.map(point).join(" ")}" stroke-dashoffset="${coordinate(run.distance%period)}" ${attrs}`).join(""):
    `<polyline points="${shaft.map(point).join(" ")}" ${attrs}`;
  return body+
    (heads?`<path d="${heads}" fill="${color}"/>`:(item.arrows?.heads??[]).map(head=>`<polygon points="${head.map(point).join(" ")}" fill="${color}"/>`).join(""));
}
function svgPath(item:Extract<Primitive,{kind:"path"}>,route?:string,heads?:string,view?:Rect,mm=1){
  const color=paint(item.color),width=coordinate(item.width);
  const fill=item.closed&&item.fill?svgText(item.fill):"none";
  const style=`fill="${fill}" stroke="${color}" stroke-width="${width}"`+
    (item.arrow===undefined&&item.linePattern==="dashed"?outlineAttr(item.width):"");
  if(item.arrow!==undefined)return svgArrow(item,style,color,route,heads,view,mm);
  if(view&&item.chartRole==="guide"&&!route){
    return printLineRuns(item.points,view,Math.max(item.width,1/mm)).map(run=>
      `<polyline points="${run.points.map(point).join(" ")}" stroke-dashoffset="${run.distance}" ${style} stroke-linecap="round" stroke-linejoin="round"/>`).join("");
  }
  if(route&&!item.junction)return `<path d="${route}" ${style} fill-rule="evenodd" stroke-linecap="round" stroke-linejoin="round"/>`;
  if(item.segments?.length){
    if(view&&!item.closed&&item.segments.length>8&&item.segments.every(s=>!s.controls)){
      const points=[item.segments[0].from,...item.segments.map(s=>s.to)];
      const d=printLineRuns(points,view,Math.max(item.width,1/mm)).map(run=>"M"+run.points.map(point).join(" ")).join("");
      return `<path d="${d}" ${style} stroke-linecap="round" stroke-linejoin="round"/>`;
    }
    const commands=item.segments.map(({to,controls})=>controls?`C ${point(controls.c1)} ${point(controls.c2)} ${point(to)}`:`L ${point(to)}`);
    return `<path d="M ${point(item.segments[0].from)} ${commands.join(" ")}${item.closed?" Z":""}" ${style} fill-rule="evenodd" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  if(!item.curved)return `<polyline points="${item.points.map(point).join(" ")}" ${style} stroke-linecap="round" stroke-linejoin="round"/>`;
  const [a,b,c,d]=item.points;
  if(!item.junction)return `<path d="M ${point(a)} C ${point(b)} ${point(c)} ${point(d)}" ${style} stroke-linecap="round"/>`;
  const {x1,xStart,mid,xEnd,x2}=topicBranchProfile(item),{start,end}=item.junction;
  const xy=(x:number,y:number)=>point({x,y});
  const curve=route?`<path d="${route}" ${style} stroke-linecap="round"/>`:
    `<path d="M ${xy(xStart,a.y)} C ${xy(mid,a.y)} ${xy(mid,d.y)} ${xy(xEnd,d.y)}" ${style}/>`;
  let path="";
  const writer:Parameters<typeof traceBranchTaper>[0]={
    moveTo:(x,y)=>path+=`M ${xy(x,y)} `,
    lineTo:(x,y)=>path+=`L ${xy(x,y)} `,
    bezierCurveTo:(x1,y1,x2,y2,x,y)=>path+=`C ${xy(x1,y1)} ${xy(x2,y2)} ${xy(x,y)} `,
    closePath:()=>path+="Z ",
  };
  if(start!==undefined&&x1!==xStart)traceBranchTaper(writer,x1,xStart,a.y,start,item.width);
  if(xEnd!==x2)traceBranchTaper(writer,xEnd,x2,d.y,item.width,end);
  return path?curve+`<path fill="${color}" d="${path.trimEnd()}"/>`:curve;
}

function rotate(box:Box,content:string){
  if(!box.rotation)return content;
  const center={x:box.at.x+box.width/2,y:box.at.y+box.height/2};
  return `<g transform="rotate(${coordinate(box.rotation*180/Math.PI)} ${point(center)})">${content}</g>`;
}
function svgMark(mark?:AccentMark){
  if(!mark)return "";
  return mark.strokeWidth?`<path d="${mark.path}" fill="none" stroke="${paint(mark.fill)}" stroke-width="${mark.strokeWidth}" stroke-linecap="round"/>`:
    `<path d="${mark.path}" fill="${paint(mark.fill)}"/>`;
}
function svgBox(item:Extract<PaintedItem,{kind:"box"}>){
  const {at,width,height}=item.box,{underline}=item;
  const weight=item.strokeWidth??DEFAULT_SHAPE_STROKE,stroke=paint(item.stroke);
  const radius=Math.min(item.radius,width/2,height/2);
  const dash=item.dashed?outlineAttr(weight):"";
  if(item.shape!=="rect"){
    const {x,y}=at,vertices=[{x:x+width/2,y},...(item.shape==="diamond"?
      [{x:x+width,y:y+height/2},{x:x+width/2,y:y+height},{x,y:y+height/2}]:[{x:x+width,y:y+height},{x,y:y+height}])];
    return rotate(item.box,`<polygon points="${vertices.map(point).join(" ")}" fill="${paint(item.fill)}" stroke="${stroke}" stroke-width="${weight}"${dash} stroke-linejoin="round"/>`);
  }
  const frame=`<rect x="${coordinate(at.x)}" y="${coordinate(at.y)}" width="${coordinate(width)}" height="${coordinate(height)}" `+
    `rx="${coordinate(radius)}" fill="${item.fill==="transparent"?"none":paint(item.fill)}"`;
  if(underline){
    const fill=item.fill==="transparent"?"":frame+"/>";
    if(weight===0)return fill;
    const x1=coordinate(at.x),x2=coordinate(at.x+width),y=coordinate(at.y+height),r=coordinate(weight/2);
    const side=underline==="right"?x2:x1,sweep=underline==="right"?1:0;
    return fill+`<path d="M ${x1} ${y} H ${x2}" stroke="${stroke}" stroke-width="${coordinate(weight)}"/>`+
      (underline==="joined"?"":`<path d="M ${side} ${y-r} A ${r} ${r} 0 0 ${sweep} ${side} ${y+r} Z" fill="${stroke}"/>`);
  }
  const mark=item.mark?`<g transform="translate(${point(at)})">${svgMark(item.mark)}</g>`:"";
  return rotate(item.box,frame+` stroke="${stroke}" stroke-width="${coordinate(weight)}"${dash}/>`+mark);
}

const anchor={left:"start",center:"middle",right:"end"};
// The print pass measures the finished SVG after fonts load. Keep the
// original layout's local bounds, including the alignment of rotated text.
function paperBox(box:Box,align="center",vertical="middle"){
  const {at:{x,y},width,height}=box;
  return ` data-paper-box="${x} ${y} ${width} ${height} ${align==="left"?0:align==="right"?1:.5} ${vertical==="top"?0:vertical==="bottom"?1:.5}"`;
}
const rect=(x:number,y:number,w:number,h:number,attrs="")=>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${attrs}/>`;

function svgInkPath(points:readonly InkPoint[],fill:string,opacity:number,view?:Rect){
  if(view){
    const {d,width}=printInkPath(points,view);
    const paint=width?`fill="none" stroke="${fill}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"`:`fill="${fill}"`;
    return `<path d="${d}" ${paint} opacity="${opacity}"/>`;
  }
  const contours:string[]=[];
  for(const [i,p] of points.entries()){
    const r=p.radius,arc=`A ${r} ${r} 0 1 1`;
    contours.push(`M ${p.x+r} ${p.y} ${arc} ${p.x-r} ${p.y} ${arc} ${p.x+r} ${p.y} Z`);
    const hull=points[i+1]&&inkSegmentHull(p,points[i+1]);
    if(hull)contours.push(`M ${hull.map(point).join(" ")} Z`);
  }
  return `<path d="${contours.join(" ")}" fill="${fill}" opacity="${opacity}"/>`;
}

function svgInk({points,color,highlighter,nib}:Extract<Primitive,{kind:"ink"}>,grain:(color:string)=>string,view?:Rect){
  const fill=svgText(color);
  if(!nib||highlighter)return svgInkPath(points,fill,highlighter?.4:1,view);
  const strokes=pigment(points,nib).map(layer=>svgInkPath(layer.points,layer.grain?grain(color):fill,layer.opacity,view));
  const contours:string[]=[];
  // Keep the pressure and direction history of every bristle. Collapse
  // only consecutive vertices entirely on the same side of the clip.
  let previous=0,tail=0;
  const opacity=inkRibbons(points,nib,{
    moveTo:(x,y)=>{
      previous=0;tail=view?inkOutside(view,x,y,.01):0;contours.push("M"+point({x,y}));
    },
    lineTo:(x,y)=>{
      const code=view?inkOutside(view,x,y,.01):0;
      if(previous&tail&code)contours.pop();
      else previous=tail;
      tail=code;contours.push("L"+point({x,y}));
    },
    closePath:()=>contours.push("Z")
  });
  if(opacity)strokes.push(`<path d="${contours.join("")}" fill="${fill}" opacity="${opacity}"/>`);
  return strokes.join("");
}

function svgCard({box,layout,mark,bullet}:Extract<PaintedItem,{kind:"cardText"}>,context:CanvasRenderingContext2D,pen?:DrawingPen,ink?:string,print=false){
  const parts:string[]=[];
  const baseInk=ink??cardInk(box,"light");
  const note=layout.hasNote?notePalette(baseInk):undefined;
  const darkPaper=layout.hasJson&&contrastInk(baseInk)==="#000";
  const stack=lettering(pen,box.content.fontFamily);
  if(mark)parts.push(svgMark(mark));
  function bands(){
    for(const b of layout.bands){
      if(b.kind==="callout"&&note){
        parts.push(rect(b.x,b.y,b.width,b.height,`fill="${note[b.accent]}" rx="${b.radius}" opacity="${note.opacity}"`));
      }else if(b.kind==="quote"&&b.accent&&note){
        parts.push(rect(b.x,b.y,b.width,b.height,`fill="${note[b.accent]}"`));
      }else if(b.kind==="icon"){
        parts.push(`<path transform="translate(${b.x} ${b.y})" d="${svgText(b.path)}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>`);
      }else parts.push(rect(b.x,b.y,b.width,b.height,b.kind==="leader"?'opacity=".14"':b.kind==="code"?'rx="8" opacity=".08"':'opacity=".42"'));
    }
  }
  function appendFormula(formula:NonNullable<typeof layout.glyphs[number]["formula"]>,x:number,y:number,width:number){
    parts.push(`<g${print?' data-paper-math=""':""} transform="translate(${x} ${y}) scale(${width/formula.width})">`);
    for(const shape of formula.shapes){
      if(shape.clip){
        const [left,top,w,h]=shape.clip;
        parts.push(`<svg x="${left}" y="${top}" width="${w}" height="${h}" viewBox="${shape.clip.join(" ")}" overflow="hidden">`);
      }
      const rotate=shape.rotation?" rotate("+shape.rotation.join(" ")+")":"";
      const transform=`transform="translate(${shape.x} ${shape.y}) scale(${shape.sx} ${shape.sy})${rotate}"`;
      const ink=svgText(shape.color??"currentColor");
      if("d" in shape)parts.push(`<path ${transform} d="${svgText(shape.d)}" ${shape.stroke?`fill="none" stroke="${ink}" stroke-width="${shape.stroke}"`:`fill="${ink}"`}/>`);
      else parts.push(`<text ${transform} fill="${ink}" font-size="${shape.size}" font-family="serif">${svgText(shape.text)}</text>`);
      if(shape.clip)parts.push("</svg>");
    }
    parts.push("</g>");
  }
  bands();
  let baseline:number|undefined;
  function appendSymbol(stamp:ReturnType<typeof noteSymbol>){
    parts.push(`<g transform="translate(${stamp.x} ${stamp.y}) scale(${stamp.scale})" stroke="${stamp.stroke}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none">`);
    if(stamp.box)parts.push(rect(1.5,1.5,17,17,`rx="3.5"`+(stamp.fill?` fill="${stamp.fill}" stroke="none"`:"")));
    for(const line of stamp.lines)parts.push(`<polyline points="${line.join(" ")}"/>`);
    parts.push("</g>");
  }
  function appendGlyph(run:typeof layout.glyphs[number]){
    const {formula,font,text,x,baseline:y,width,size,link,underline,strike,marker,color:runColor}=run;
    // A formatted line is one unit. Keep all its glyph advances, emphasis,
    // inline maths and decorations together, including at a sheet seam.
    if(print&&baseline!==y){
      if(baseline!==undefined)parts.push("</g>");
      baseline=y;
      const align=box.content.align==="center"?.5:box.content.align==="right"?1:0;
      parts.push(`<g data-paper-row="${box.width} ${box.height} ${size} ${align}">`);
    }
    if(run.symbol&&note){
      appendSymbol(noteSymbol(run.symbol,run,y,note));
      return;
    }
    if(formula){
      appendFormula(formula,x,y,width);
      return;
    }
    const face=letteredFont(font,stack);
    if(face!==font)context.font=face;
    const fit=face!==font&&context.measureText(text).width>width?` textLength="${width}" lengthAdjust="spacingAndGlyphs"`:"";
    const tone=runColor&&!ink&&!(layout.hasJson&&box.content.color)?(darkPaper?darkJsonInk[runColor]:runColor):undefined;
    const accent=note&&run.accent?` fill="${note[run.accent]}"`:"";
    const color=accent||(tone?` fill="${paint(tone)}"`:bullet&&marker&&text==="●"?` fill="${paint(bullet)}"`:"");
    parts.push(`<text x="${x}" y="${y}" style="font:${svgText(face)}"${color}${fit}>${svgText(text)}</text>`);
    const thickness=Math.max(1,size/16);
    if(link||underline)parts.push(rect(x,y+thickness,width,thickness,accent));
    if(strike)parts.push(rect(x,y-size*.32,width,thickness,accent));
  }
  for(const run of layout.glyphs)appendGlyph(run);
  if(print&&baseline!==undefined)parts.push("</g>");
  return `<g color="${svgText(baseInk)}" fill="currentColor" text-anchor="start">${parts.join("")}</g>`;
}

function svgTextBlock(item:Extract<PaintedItem,{kind:"textBlock"}>,context:CanvasRenderingContext2D,pen?:DrawingPen,print=false,view?:Rect,mm=1){
  const {box:{width,height},textAlign,fontSize,lines,background,clip}=item;
  const font=letteredFont(standaloneFont(fontSize*(item.letterScale??1),item),lettering(pen,item.fontFamily,item.face)),x=textAlign==="right"?width:textAlign==="center"?width/2:0;
  context.font=font;
  const metrics=context.measureText("国Mg"),step=fontSize*1.4;
  const baseline=(step+(metrics.fontBoundingBoxAscent??fontSize*.8)-(metrics.fontBoundingBoxDescent??fontSize*.2))/2;
  const decoration=[item.strike&&"line-through",item.underline&&"underline"].filter(Boolean).join(" ")||"none";
  const runs:string[]=[];
  // Small type uses the bounding box of the entire block for enhancement.
  // Preserve that measurement even when only part of it is printed.
  const visible=view&&lines.length>8&&fontSize*(item.letterScale??1)*mm*72/25.4>=smallTypePt?
    printRows(item.box,view):undefined;
  const first=visible?Math.max(0,Math.floor(visible.top/step)-2):0;
  const end=visible?Math.min(lines.length,Math.ceil(visible.bottom/step)+2):lines.length;
  for(let i=first;i<end&&(!clip||i*step<height);i++){
    const row=lines[i],text=row.endsWith(" ")&&context.measureText(row).width>width?row.trimEnd():row;
    const fit=width>=fontSize&&context.measureText(text).width>width?` textLength="${width}" lengthAdjust="spacingAndGlyphs"`:"";
    runs.push(`<tspan x="${x}" y="${i*step+baseline}"${fit}>${svgText(text)}</tspan>`);
  }
  const bounds=print?paperBox({...item.box,at:{x:0,y:0}},textAlign,item.cell?"middle":"top"):"";
  return ((!print||!item.cell)&&background?rect(0,0,width,height,`fill="${svgText(background)}"`):"")+svgMark(item.mark)+
    `<text${bounds} text-anchor="${anchor[textAlign]}" fill="${paint(standaloneInk(item,"light"))}" style="font:${svgText(font)}" text-decoration="${decoration}">${runs.join("")}</text>`;
}

function svgGrid(item:Extract<Primitive,{kind:"tableGrid"}>,print=false){
  const {at:{x,y},width,height}=item.box;
  const fills=item.backgrounds.map(({box,color})=>rect(box.at.x,box.at.y,box.width,box.height,`fill="${svgText(color)}"`));
  const rows=item.rowEdges.slice(1,-1).map(edge=>`M ${x} ${y+edge} h ${width}`);
  const columns=item.columnEdges.slice(1,-1).map(edge=>`M ${x+edge} ${y} v ${height}`);
  return rect(x,y,width,height,`fill="${canvasThemes.light.table}"`)+fills.join("")+
    `<path${print?' data-paper-role="grid"':""} fill="none" stroke="${canvasThemes.light.tableGrid}" d="M ${x} ${y} h ${width} v ${height} h ${-width} Z ${rows.join(" ")} ${columns.join(" ")}"/>`;
}

function penFrames(pen:DrawingPen,defs:string[]){
  const tiles=new Map<string,string>();
  return (item:Frame&PaintedItem,role:DrawingRole,owner:string)=>{
    const {box,fill}=item,weight=item.strokeWidth??DEFAULT_SHAPE_STROKE;
    const ink=paint(pen.outline?.(fill,item.stroke)??item.stroke);
    const d=pathData(path=>pen.frame(path,item,penVariant(item.topicId??owner)));
    const width=item.rule?Math.min(box.width,box.height):weight;
    const dash=item.dashed?outlineAttr(weight):"";
    const contour=`<path d="${d}" fill="none" stroke="${item.rule?paint(fill):ink}" stroke-width="${coordinate(width)}"${dash} stroke-linecap="round" stroke-linejoin="round"/>`;
    let paper="";
    if(!item.rule&&fill!=="transparent"){
      paper=item.underline?rect(0,0,box.width,box.height,`rx="${item.radius}" fill="${paint(fill)}"`):
        `<path d="${d}" fill="${paint(fill)}"/>`;
      const opacity=hatchOpacity(pen,role,item,fill),hatch=pen.hatch;
      if(opacity&&hatch&&ink!=="transparent"&&ink!=="none"){
        const hatchColor=item.hatchInk?paint(item.hatchInk):ink;
        let id=tiles.get(hatchColor);
        if(!id){
          id="hatch-"+tiles.size;tiles.set(hatchColor,id);
          defs.push(`<pattern id="${id}" width="${hatch.size}" height="${hatch.size}" patternUnits="userSpaceOnUse"><path d="${hatch.path}" stroke="${hatchColor}" stroke-width="${hatch.width}" fill="none"/></pattern>`);
        }
        paper+=`<path d="${d}" fill="url(#${id})" opacity="${opacity}"/>`;
      }
    }
    return rotate(box,`<g transform="translate(${point(box.at)})">${paper}${svgMark(item.mark)}${width?contour:""}</g>`);
  };
}

type PrintSheet={prefix:string;mmPerUnit:number;items:(group:DrawGroup)=>readonly Primitive[]};

function inkRole(ink:Extract<Primitive,{kind:"ink"}>,group:DrawGroup,mm:number){
  if(!ink.highlighter)return "ink";
  // A dot or hairline can lie entirely in a gap between hatch lines.
  const {min,max}=group.bounds;
  return Math.max(max.x-min.x,max.y-min.y)*mm<3||ink.points.every(p=>p.radius*mm<.3)?"ink":"highlight";
}
export function renderSceneSvg(scene:Scene,title:string,x:number,y:number,width:number,height:number,imageUrl?:(id:string)=>string,token="paper",sheet?:PrintSheet):string{
  const context=topicMeasureContext();
  if(!context)throw new Error("无法测量文字。");
  const markup:string[]=[],defs:string[]=[],labels=new NodeLabelPainter(),images=new Map<string,string>();
  // A crop overview can span millions of world units at a nominal scale.
  // Bound its hatch density without changing the physical scale of paper tiles.
  const tile=sheet?{min:{x,y},max:{x:x+width,y:y+height}}:undefined;
  const hatchMm=sheet?Math.min(sheet.mmPerUnit,1200/Math.max(width,height)):0;
  const pencils=new Map<string,string>(),clips=new Map<string,string>();
  function grain(color:string){
    // Print the pressure layers as paths. A tiled screen texture causes
    // Chromium to embed a page-sized, low-resolution bitmap in the PDF.
    if(sheet)return svgText(color);
    const previous=pencils.get(color);
    if(previous)return previous;
    const tile=graphite(color);
    if(!tile||!("toDataURL" in tile))return svgText(color);
    const id="paper-grain-"+pencils.size,fill="url(#"+id+")";
    const size=`width="${tile.width}" height="${tile.height}"`;
    defs.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" ${size}><image ${size} href="${tile.toDataURL()}"/></pattern>`);
    pencils.set(color,fill);
    return fill;
  }
  const {pen,palette}=drawingTheme(token),frame=!sheet&&pen&&penFrames(pen,defs);
  let paper:string=canvasThemes.light.bg;
  const appendImage=(item:Extract<PaintedItem,{kind:"image"}>)=>{
    const {box,assetId}=item;
    if(sheet&&imageUrl){
      markup.push(rotate(box,`<image x="${box.at.x}" y="${box.at.y}" width="${box.width}" height="${box.height}" preserveAspectRatio="none" href="${svgText(imageUrl(assetId))}"/>`));
      return;
    }
    let id=images.get(assetId);
    if(!id){
      if(!imageUrl)throw new Error("缺少图片数据。");
      id="image-"+images.size;images.set(assetId,id);
      defs.push(`<image id="${id}" width="1" height="1" preserveAspectRatio="none" href="${svgText(imageUrl(assetId))}"/>`);
    }
    markup.push(rotate(box,`<use href="#${id}" transform="translate(${point(box.at)}) scale(${box.width} ${box.height})"/>`));
  };
  const appendBlock=(item:Extract<PaintedItem,{kind:"cardText"|"textBlock"}>,style:typeof pen,colors:typeof palette,view:Rect|undefined)=>{
    const {box}=item,clip=item.kind==="cardText"||item.clip;
    const key=box.width+" "+box.height;
    let id=sheet?clips.get(key):undefined;
    if(clip&&!id){
      id=(sheet?.prefix??"")+"clip-"+defs.length;
      defs.push(`<clipPath id="${id}">${rect(0,0,box.width,box.height)}</clipPath>`);
      if(sheet)clips.set(key,id);
    }
    // The grid has already painted the entire cell, including its print marker.
    const content=item.kind==="cardText"?svgCard(item,context,style,colors?.ink,!!sheet):svgTextBlock(item,context,style,!!sheet,view,sheet?.mmPerUnit);
    markup.push(rotate(box,`<g transform="translate(${point(box.at)})"${clip?` clip-path="url(#${id})"`:""}>${content}</g>`));
  };
  const appendLabel=(item:Extract<PaintedItem,{kind:"nodeLabel"|"text"}>,style:typeof pen,group:DrawGroup)=>{
    if(item.kind==="nodeLabel"){
      const {box,fontSize,weight}=item,cx=box.at.x+box.width/2,cy=box.at.y+box.height/2;
      const stack=lettering(style,item.fontFamily),runs=labels.runs(context,item,stack);
      const lines=runs.map(run=>`<tspan x="${coordinate(cx+run.x)}" y="${coordinate(cy+run.baseline)}"${run.fit?` textLength="${coordinate(run.fit)}" lengthAdjust="spacingAndGlyphs"`:""}>${svgText(run.text)}</tspan>`);
      const bounds=sheet?paperBox(box,item.align,item.verticalAlign):"";
      markup.push(rotate(box,`<text${bounds} fill="${svgText(item.color)}" font-size="${coordinate(fontSize)}" font-weight="${weight}"${svgFamily(item.fontFamily,stack)}>${lines.join("")}</text>`));
    }else{
      if(item.mark)markup.push(svgMark(item.mark));
      if(item.foldWidth){
        const {x,y,width,height}=foldPill(item.at,item.size,item.foldWidth);
        markup.push(rect(x,y,width,height,`rx="${height/2}" fill="${svgText(item.color)}" fill-opacity=".14"`));
      }
      const limit=sheet&&item.maxWidth?` data-paper-width="${item.maxWidth}"`:sheet&&group.drawing==="connector"?' data-paper-caption=""':"";
      markup.push(`<text${limit} x="${coordinate(item.at.x)}" y="${coordinate(item.at.y)}" text-anchor="${anchor[item.align]}" dominant-baseline="central" `+
        `fill="${svgText(item.color)}" font-size="${coordinate(item.size)}" font-weight="${item.weight}"${svgFamily(item.fontFamily,lettering(style,item.fontFamily))}>${svgText(item.text)}</text>`);
    }
  };
  const appendGroup=(group:DrawGroup,source:Primitive,view:Rect|undefined,style:typeof pen,colors:typeof palette)=>{
    const item:PaintedItem=colors?paintedItem(colors,group.drawing!,source):source;
    const role=sheet&&(source.chartRole??(source.kind==="box"&&source.rule?"grid":
      source.kind==="ink"?inkRole(source,group,hatchMm):undefined));
    if(role)markup.push(`<g data-paper-role="${role}">`);
    if(item.kind==="box")markup.push(frame&&group.drawing?frame(item,group.drawing,group.id):svgBox(item));
    else if(item.kind==="path"){
      const variant=style?penVariant(group.id):0;
      const heads=style?.heads;
      markup.push(svgPath(item,style?pathData(p=>style.line(p,item,variant)):undefined,
        heads&&item.arrows?pathData(p=>heads(p,item,variant)):undefined,view,sheet?.mmPerUnit));
    }
    else if(item.kind==="nodeLabel"||item.kind==="text")appendLabel(item,style,group);
    else if(item.kind==="ink"){
      markup.push(svgInk(item,grain,view));
      if(sheet&&role==="highlight"){
        const dashes:string[]=[];
        highlightDashes(item.points,{min:{x,y},max:{x:x+width,y:y+height}},hatchMm,(a,b,step)=>{
          const d=coordinate(step);
          if(d)dashes.push(`M${coordinate(a)} ${coordinate(b)}l-${d} ${d}`);
        });
        markup.push(`<path class="paper-hatch" display="none" stroke-width="${minimumLineMm/hatchMm}" d="${dashes.join("")}"/>`);
      }
    }
    else if(item.kind==="tableGrid")markup.push(svgGrid(item,!!sheet));
    else if(item.kind==="image"){
      appendImage(item);
      if(sheet&&imageUrl)return;
    }else appendBlock(item,style,colors,view);
    if(role)markup.push("</g>");
  };
  for(const group of scene){
    const style=group.drawing?pen:undefined;
    const colors=group.drawing?palette:undefined;
    if(colors)paper=colors.paper;
    const placement=topicPlacement(group),matrix=placement?.origin.transform?.matrix;
    const view=matrix?undefined:tile;
    if(group.clip){
      const box=group.clip,key=[box.at.x,box.at.y,box.width,box.height,box.rotation].join(" ");
      let id=clips.get(key);
      if(!id){
        id=(sheet?.prefix??"")+"frame-clip-"+defs.length;
        const {at,width,height,rotation}=box;
        const transform=rotation?`transform="rotate(${coordinate(rotation*180/Math.PI)} ${at.x+width/2} ${at.y+height/2})"`:"";
        defs.push(`<clipPath id="${id}">${rect(at.x,at.y,width,height,transform)}</clipPath>`);
        clips.set(key,id);
      }
      markup.push(`<g clip-path="url(#${id})">`);
    }
    if(matrix)markup.push(`<g transform="matrix(${matrix.join(" ")})">`);
    for(const source of sheet?sheet.items(group):matrix?placement!.local.items:group.items){
      if(!source.editorOnly)appendGroup(group,source,view,style,colors);
    }
    if(matrix)markup.push("</g>");
    if(group.clip)markup.push("</g>");
  }
  const writing=installedWriting(pen?.handwriting);
  if(!sheet&&writing&&markup.some(part=>part.includes(handFamilies[writing.hand].latin))){
    const font=(name:string,data:string)=>`@font-face{font-family:"${name}";src:url(data:font/woff2;base64,${data}) format("woff2")}`;
    const han=markup.some(part=>/[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/.test(part));
    const names=handFamilies[writing.hand];
    defs.push(`<metadata>${svgText(writing.license)}</metadata><style>${font(names.latin,writing.latin)}`+
      (writing.script?font(runningHand,writing.script):"")+(han?font(names.chinese,writing.chinese):"")+"</style>");
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" `+
    `viewBox="${coordinate(x)} ${coordinate(y)} ${width} ${height}">\n<title>${svgText(title)}</title>\n`+
    (defs.length?`<defs>${defs.join("")}</defs>\n`:"")+
    `<rect x="${coordinate(x)}" y="${coordinate(y)}" width="${width}" height="${height}" fill="${paper}"/>\n`+
    `<g font-family="${svgText(fontChoice().stack)}" text-anchor="middle" xml:space="preserve">${markup.join("")}</g>\n</svg>\n`;
}

export function renderMindMapSvg(group:DrawGroup,title:string,x:number,y:number,width:number,height:number,token="paper"){
  return renderSceneSvg([group],title,x,y,width,height,undefined,token);
}
