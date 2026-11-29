import {DEFAULT_SHAPE_STROKE} from "../core/document.ts";
import type {Point} from "../core/geometry.ts";
import {textFallback,nodeFont,topicMeasureContext} from "../platform/text-metrics.ts";
import {canvasThemes} from "../platform/theme.ts";
import type {DrawGroup,Primitive} from "../scene/board.ts";
import {centeredNodeRuns} from "./canvas2d/node-text.ts";
import {topicBranchProfile,traceBranchTaper} from "./topic-branch.ts";

const entities:Record<string,string>={"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"};
export const svgText=(text:string)=>text.toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,"\ufffd")
  .replace(/[&<>"]/g,ch=>entities[ch]);
const coordinate=(n:number)=>Number(n.toFixed(4));
const point=({x,y}:Point)=>`${coordinate(x)} ${coordinate(y)}`;

function topicPath(item:Extract<Primitive,{kind:"path"}>){
  const color=svgText(item.color),width=coordinate(item.width);
  const style=`fill="none" stroke="${color}" stroke-width="${width}"`;
  if(item.segments?.length){
    const commands=item.segments.map(({to,controls})=>controls?`C ${point(controls.c1)} ${point(controls.c2)} ${point(to)}`:`L ${point(to)}`);
    return `<path d="M ${point(item.segments[0].from)} ${commands.join(" ")}" ${style} stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  if(!item.curved)return `<polyline points="${item.points.map(point).join(" ")}" ${style} stroke-linecap="round" stroke-linejoin="round"/>`;
  const [a,b,c,d]=item.points;
  if(!item.junction)return `<path d="M ${point(a)} C ${point(b)} ${point(c)} ${point(d)}" ${style} stroke-linecap="round"/>`;
  const {x1,xStart,mid,xEnd,x2}=topicBranchProfile(item),{start,end}=item.junction;
  const xy=(x:number,y:number)=>point({x,y});
  const curve=`<path d="M ${xy(xStart,a.y)} C ${xy(mid,a.y)} ${xy(mid,d.y)} ${xy(xEnd,d.y)}" ${style}/>`;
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

function topicBox(item:Extract<Primitive,{kind:"box"}>){
  const {at,width,height}=item.box,{underline}=item;
  const weight=item.strokeWidth??DEFAULT_SHAPE_STROKE,stroke=svgText(item.stroke);
  const radius=Math.min(item.radius,width/2,height/2);
  const frame=`<rect x="${coordinate(at.x)}" y="${coordinate(at.y)}" width="${coordinate(width)}" height="${coordinate(height)}" `+
    `rx="${coordinate(radius)}" fill="${item.fill==="transparent"?"none":svgText(item.fill)}"`;
  if(underline){
    const fill=item.fill==="transparent"?"":frame+"/>";
    if(weight===0)return fill;
    const x1=coordinate(at.x),x2=coordinate(at.x+width),y=coordinate(at.y+height),r=coordinate(weight/2);
    const side=underline==="right"?x2:x1,sweep=underline==="right"?1:0;
    return fill+`<path d="M ${x1} ${y} H ${x2}" stroke="${stroke}" stroke-width="${coordinate(weight)}"/>`+
      (underline==="joined"?"":`<path d="M ${side} ${y-r} A ${r} ${r} 0 0 ${sweep} ${side} ${y+r} Z" fill="${stroke}"/>`);
  }
  return frame+` stroke="${stroke}" stroke-width="${coordinate(weight)}"/>`;
}

export function renderMindMapSvg(group:DrawGroup,title:string,x:number,y:number,width:number,height:number):string{
  const context=topicMeasureContext();
  if(!context)throw new Error("无法测量脑图文字。");
  const markup:string[]=[];
  for(const item of group.items){
    if(item.kind==="box")markup.push(topicBox(item));
    else if(item.kind==="path")markup.push(topicPath(item));
    else if(item.kind==="nodeLabel"){
      const {box,fontSize,weight}=item,cx=box.at.x+box.width/2,cy=box.at.y+box.height/2;
      context.font=nodeFont(fontSize,weight);
      const runs=centeredNodeRuns(item.rows??[item.text],fontSize,fontSize*1.35,text=>context.measureText(text));
      const lines=runs.map(run=>`<tspan x="${coordinate(cx+run.x)}" y="${coordinate(cy+run.baseline)}">${svgText(run.text)}</tspan>`);
      markup.push(`<text fill="${svgText(item.color)}" font-size="${coordinate(fontSize)}" font-weight="${weight}">${lines.join("")}</text>`);
    }else if(item.kind==="text"){
      markup.push(`<text x="${coordinate(item.at.x)}" y="${coordinate(item.at.y)}" dominant-baseline="central" `+
        `fill="${svgText(item.color)}" font-size="${coordinate(item.size)}" font-weight="${item.weight}">${svgText(item.text)}</text>`);
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" `+
    `viewBox="${coordinate(x)} ${coordinate(y)} ${width} ${height}">\n<title>${svgText(title)}</title>\n`+
    `<rect x="${coordinate(x)}" y="${coordinate(y)}" width="${width}" height="${height}" fill="${canvasThemes.light.bg}"/>\n`+
    `<g font-family="${svgText(textFallback)}" text-anchor="middle" xml:space="preserve">${markup.join("")}</g>\n</svg>\n`;
}
