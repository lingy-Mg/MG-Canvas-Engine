import {defaultFont,textFallback} from "../platform/text-metrics.ts";
import {connectorArrows} from "../scene/connector-arrows.ts";
import {estimatedTextWidth} from "../features/text-layout.ts";
import type {DrawingRole,Primitive} from "../scene/board.ts";
import type {AccentMark,DrawingPalette,PaintedItem} from "./drawing-palette.ts";
import type {Frame} from "./drawing-theme.ts";

const navy="#111b34",blue="#092578",vermilion="#e74420";
export const fineline:DrawingPalette={
  id:"fineline",paper:"#ffffff",grid:"#cbd2df",card:"#ffffff",ink:navy,muted:navy,rule:"#25344c",
  root:"#cce9ff",onRoot:navy,note:"#fff0b8",accent:"#2166d0",onAccent:"#ffffff",
  section:{fill:"#ffffff0a"},outline:"standard",calendar:{accent:"#ed822c",weekend:"#ffffff"},
  branches:[["#218668","#d9f7e9","#ffffff"],["#ea913c","#fff0d9","#ffffff"],
    ["#2366c8","#c8e5ff","#ffffff"],["#7943af","#eeddff","#ffffff"]],
  finish:finishPen,
};
export const manuscript:DrawingPalette={
  id:"manuscript",paper:"#fffbf2",grid:"#e2dccf",dots:"none",card:"#fffbf2",ink:blue,muted:blue,rule:"#435893",
  root:"#fffbf2",onRoot:blue,note:"#fff1b7",accent:vermilion,onAccent:"#ffffff",
  section:{fill:"#fffbf20a"},outline:"standard",calendar:{accent:vermilion,weekend:"#fffbf2"},
  branches:[[blue,"#fffbf2","#fffbf2"]],finish:finishPen,
};

// All coordinates are local to the painted primitive. No document edits or
// per-frame noise. The weak palette cache shares marks with SVG and drag views.
function rule(x:number,y:number,width:number,fill:string,strokeWidth:number,rise=0):AccentMark{
  const bend=Math.min(width*.015,1.9);
  return {fill,strokeWidth,path:`M${x} ${y} q${width*.48} ${-bend-rise} ${width} ${-rise}`};
}
function ring(x:number,y:number,size:number,fill:string,double:boolean):AccentMark{
  const w=size*1.13,h=size*.99;
  const path=`M${x+w} ${y} c${w*.15} ${-h*1.5} ${-w*1.78} ${-h*1.18} ${-w*2} 0 s${w*1.72} ${h*1.15} ${w*2} ${-h*.08}`;
  const second=double?` M${x+w*.87} ${y-h*.44} c${-w*.66} ${-h*1.08} ${-w*2.07} ${h*.06} ${-w*1.66} ${h*1.03} s${w*2.07} ${-h*.03} ${w*1.85} ${-h*.71}`:"";
  return {fill,path:path+second,strokeWidth:size*(double?.099:.108)};
}
function branch(p:DrawingPalette,slot=0){
  return p.branches[(slot+2)%p.branches.length];
}
function outline(p:DrawingPalette,role:DrawingRole,item:Frame,source:Frame):PaintedItem{
  const script=p===manuscript,depth=item.topicDepth;
  const {width:w,height:h}=item.box,small=Math.min(w,h);
  let {fill,radius}=item,stroke=p.ink,weight=item.strokeWidth??1.5;
  let mark:AccentMark|undefined,hatchInk:string|undefined;
  const clear=source.fill==="transparent";
  function topic(depth:number){
    if(script){
      fill=p.paper;weight=depth===0?1.36:0;
      if(depth===1&&!clear)mark=rule(w*.06,h*.82,w*.88,p.ink,Math.min(2.4,h*.04),1);
    }else{
      const [,first]=branch(p,item.branch);
      fill=depth===0?p.root:depth===1?first:p.card;
      weight=depth===0?2.65:depth===1?2.28:1.88;
      radius=Math.min(small*.35,Math.max(11,radius*1.35));
      if(depth===0)hatchInk="#58a3da";
      if(depth===1&&item.branch===1)stroke="#382454";
    }
  }
  function calendar(){
    if(item.calendarHeader){
      radius=script?0:Math.min(14,small*.12);
      weight=script?1.4:2.2;
      mark=rule(0,item.calendarHeader,w,p.ink,script?.88:1.35);
    }else if(weight){
      radius=script?1:9;weight=script?1.15:1.65;
    }
  }
  if(role==="calendar"){
    if(item.rule)return item;
    if(item.eventDot)return {...item,fill:"transparent",strokeWidth:0};
    calendar();
  }else if(role==="mindmap"&&depth!==undefined&&!item.underline){
    topic(depth);
  }else if(role==="sticky"){
    radius=script?0:3;weight=script?1.2:2.05;
    if(!script&&small>36)mark={fill:p.ink,strokeWidth:1.35,
      path:`M${w-14} 6l9 -5 M${w-8} 7l7 -4 M2 ${h-7}l6 -4 M4 ${h-2}l9 -6`};
  }else if(role==="card"||role==="section"){
    weight=script?1.32:2.37;radius=script?0:Math.min(16,small*.18);
  }else if(role==="shape"){
    if(script){
      fill=p.paper;
      if(radius<small*.45)radius=0;
    }else if(item.shape==="diamond"||fill===p.branches[1][1]||fill===p.branches[0][1]){
      hatchInk=fill===p.branches[0][1]?"#4fb891":"#f3a14d";
    }
    if(weight)weight=script?Math.max(1.55,weight*.86):Math.max(2.15,weight);
  }
  if(clear){fill="transparent";mark=undefined;}
  if(source.stroke==="transparent"||source.strokeWidth===0)weight=0;
  return {...item,radius,fill,stroke,strokeWidth:weight,mark,hatchInk};
}

function penLine(p:DrawingPalette,role:DrawingRole,item:Extract<PaintedItem,{kind:"path"}>,script:boolean):PaintedItem{
  if(role==="section")return {...item,color:script?p.rule:"transparent",darkColor:undefined};
  if(role==="connector"&&item.arrow&&item.arrows){
    const width=script?item.width*.84:item.width;
    const head=item.arrowhead??(script?"open":"triangle");
    return {...item,width,arrows:connectorArrows(item.points,width,item.arrow,head)};
  }
  if(role==="mindmap"&&item.topicDepth===undefined){
    const [color]=branch(p,item.branch);
    return {...item,color,darkColor:color,width:item.width*(script?.89:1.15)};
  }
  return item;
}

function penLabel(p:DrawingPalette,role:DrawingRole,item:Extract<PaintedItem,{kind:"nodeLabel"}>,script:boolean):PaintedItem{
  if(item.fontFamily&&item.fontFamily!=="system")return item;
  const {box,fontSize,rows}=item;
  const factor=role==="shape"?1.38:item.topicDepth===0?1.23:item.topicDepth===1?(script?1.46:1.35):1.32;
  const single=rows?rows.length===1:!item.text.includes("\n");
  const limit=single&&!item.vertical?Math.min(box.height/(rows?1.22:1.04),
    box.width/Math.max(1,estimatedTextWidth(rows?.[0]??item.text,1))):0;
  const size=Math.max(fontSize,Math.min(fontSize*factor,limit));
  return {...item,fontSize:size,weight:script?400:600,color:p.ink,darkColor:p.ink};
}

function penText(p:DrawingPalette,role:DrawingRole,item:Extract<PaintedItem,{kind:"text"}>,script:boolean):PaintedItem{
  let {size,weight,at}=item,mark:AccentMark|undefined;
  if(role==="calendar"&&item.calendarFit)({at,size}=item.calendarFit);
  if(role==="calendar"&&item.calendarDate){
    const compact=item.calendarDate==="compactEvent"||item.calendarDate==="compact";
    const today=item.calendarTone==="onAccent";
    const center=at.y+(compact&&!today?size*3/14:0);
    if(!today&&(item.calendarDate==="event"||item.calendarDate==="compactEvent"))
      mark=ring(at.x,center,size*(compact?1.1:.94),p.calendar!.accent!,!script&&compact);
    size*=compact&&!today?1.39:1.1;
    at={x:at.x,y:center+size*.125};
  }else if(role==="calendar"){
    if(weight>=500)weight=600;
    at={x:at.x,y:at.y+size*.12};
  }else if(role==="section"&&weight>=600){
    size*=1.38;at={x:at.x,y:at.y+5};
    if(!script)mark=rule(at.x,at.y+size*.64,Math.min(item.maxWidth??Infinity,estimatedTextWidth(item.text,size)),p.accent,2.1);
  }else if(role==="connector"){
    weight=600;size*=1.73;
    at={x:at.x,y:at.y-4};
  }
  return {...item,weight:script?400:weight,size,at,mark};
}

function penBlock(p:DrawingPalette,item:Extract<PaintedItem,{kind:"textBlock"}>,script:boolean):PaintedItem{
  const n=item.fontSize,line=item.lines[0],latin=/^[a-zA-Z]/.test(line),heading=n>=24;
  const letterScale=heading&&latin&&item.lines.length===1?1.26:1;
  const fontWeight=script||latin?500:item.fontWeight;
  let mark:AccentMark|undefined;
  if(script&&heading){
    const width=Math.min(item.box.width,estimatedTextWidth(line,n)*(latin?1.18:.95));
    const x=item.textAlign==="center"?(item.box.width-width)/2:item.textAlign==="right"?item.box.width-width:0;
    const y=n*1.33;
    mark=latin?{fill:p.ink,strokeWidth:1.34,
      path:`M${x+width*.12} ${y} c${width*.51} 1 ${width*.92} ${-n*.33} ${width*.85} ${-n*.04}`}:
      {fill:p.accent,path:`M${x} ${y} q${width*.35} ${-n*.18} ${width} ${-n*.115} q${-width*.68} 0 ${-width} ${n*.18}Z`};
  }
  return {...item,mark,fontWeight,letterScale};
}

function finishPen(p:DrawingPalette,role:DrawingRole,item:PaintedItem,source:Primitive):PaintedItem{
  const script=p===manuscript;
  if(item.kind==="box"&&source.kind==="box")return outline(p,role,item,source);
  if(item.kind==="path")return penLine(p,role,item,script);
  if(defaultFont()!=="system-sans"&&role!=="calendar")return item;
  if(item.kind==="nodeLabel"&&(role==="mindmap"||role==="shape"))return penLabel(p,role,item,script);
  if(item.kind==="text")return penText(p,role,item,script);
  if(item.kind==="textBlock"&&item.lines[0]&&(!item.fontFamily||item.fontFamily==="system"))return penBlock(p,item,script);
  if(item.kind==="cardText"&&(!item.box.content.fontFamily||item.box.content.fontFamily==="system")){
    return cardLettering(item,p,script);
  }
  return item;
}

// A short note can use its spare margin. Scale runs as a group so mixed text
// and list indents stay aligned. Keep the measured rows of dense/code cards.
function cardLettering(item:Extract<PaintedItem,{kind:"cardText"}>,p:DrawingPalette,script:boolean):PaintedItem{
  const {box,layout}=item,first=layout.glyphs[0];
  if(!first||layout.hasMath||layout.bands.length||layout.glyphs.some(run=>!run.font.endsWith(textFallback)))return item;
  let bottom=0,right=0;
  for(const run of layout.glyphs){
    bottom=Math.max(bottom,run.baseline+run.size*.22);
    right=Math.max(right,run.x+run.width);
  }
  const left=first.x,top=Math.max(0,first.baseline-first.size*.86);
  const factor=Math.max(1,Math.min(1.24,(box.width-1.65*left)/Math.max(1,right-left),
    (box.height-top*.94)/Math.max(1,bottom-top)));
  const dy=Math.max(0,Math.min(top*.52,(bottom-top)*(factor-1)*.6));
  const glyphs=layout.glyphs.map(run=>{
    const x=left+(run.x-left)*factor,baseline=top-dy+(run.baseline-top)*factor;
    const size=run.size*factor,weight=script||/^[0-9]/.test(run.text)?500:600;
    const font=run.font.replace(/\d+ [\d.]+px/,weight+" "+size+"px");
    if(run.marker&&run.text==="•")return {...run,x,baseline:baseline-size*.15,size,width:run.width*factor,
      font:"400 "+size*.43+"px sans-serif",text:"●"};
    return {...run,x,baseline,size,width:run.width*factor,font};
  });
  const title=glyphs[0];
  const mark=first.size>box.content.fontSize*1.2?rule(title.x,title.baseline+title.size*.22,
    Math.min(box.width-title.x,title.width*1.04),script?p.ink:p.accent,script?1.4:2.2):undefined;
  return {...item,layout:{...layout,glyphs},mark,bullet:script?p.accent:p.ink};
}
