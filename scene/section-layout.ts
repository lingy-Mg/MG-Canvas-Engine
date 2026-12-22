import {boxBounds} from "../core/geometry.ts";
import {DEFAULT_SECTION_TITLE} from "../core/section.ts";
import type {SectionObject} from "../core/section.ts";
import {sectionHeaderHeight} from "../features/sections.ts";
import {estimatedTextWidth,textRows} from "../features/text-layout.ts";
import type {DrawGroup,Primitive,ScenePick} from "./board.ts";
import type {Point} from "../core/geometry.ts";

export const sectionColors={
  slate:["#738298","#7c8ca3","#33455c","#d2deee"],
  blue:["#5b83c6","#7299db","#254b85","#c5dbff"],
  teal:["#428d84","#60b4a8","#225d57","#b9eee5"],
  amber:["#ac7944","#c2945f","#794916","#f3d7b2"],
  violet:["#8f72b8","#a68bce","#65448b","#ead7ff"],
} as const;

export type SectionOverview=Readonly<{
  fontFamily?:SectionObject["fontFamily"];maxZoom:number; frame:readonly Primitive[]; picks:readonly ScenePick[];
  center:Point; rows:readonly string[]; size:number; width:number; color:string; darkColor:string;
}>;

export function compactSection(group:DrawGroup,zoom:number){
  return group.section&&zoom<=group.section.maxZoom?group.section:undefined;
}

export function projectSection(section:SectionObject):DrawGroup{
  const {id,at:{x,y},width,height}=section;
  const [stroke,darkStroke,color,darkColor]=sectionColors[section.color];
  const header=sectionHeaderHeight(section),textWidth=width-32;
  const bounds=boxBounds(section),{min,max}=bounds;
  const divider=[{x,y:y+header},{x:x+width,y:y+header}];
  const frame:Primitive={kind:"box",box:section,shape:"rect",radius:9,stroke,darkStroke,strokeWidth:1.4,
    fill:section.transparent?"transparent":stroke+"10",darkFill:section.transparent?"transparent":darkStroke+"18"};
  const items:Primitive[]=[frame,
    {kind:"path",points:divider,width:1,color:stroke+"55",darkColor:darkStroke+"61"},
  ];
  const title=section.title.trim()||DEFAULT_SECTION_TITLE;
  const captions=[
    {text:title,size:17,weight:700,y:y+18},
    {text:section.description.replace(/\s+/gu," ").trim(),size:12,weight:500,y:y+38},
  ];
  for(const {text:caption,size,weight,y} of captions){
    if(!caption)continue;
    const [text]=textRows(caption,textWidth,size,{maxLines:1,flowLabel:true});
    if(text)items.push({kind:"text",fontFamily:section.fontFamily,at:{x:x+16,y},text,size,weight,color,darkColor,align:"left",maxWidth:textWidth});
  }
  const border={points:[min,{x:max.x,y:min.y},max,{x:min.x,y:max.y},min],hitPad:1};
  const center={x:x+width/2,y:y+height/2},available=width*.88;
  // Fit short names on one line. Long names get two lines at a readable relative size.
  const size=Math.min(height*.36,Math.max(available/8,available/estimatedTextWidth(title,1)));
  const rows=textRows(title,available,size,{maxLines:2,flowLabel:true});
  const titleWidth=Math.min(available,Math.max(...rows.map(row=>estimatedTextWidth(row,size))));
  const titleHeight=size*1.15*rows.length;
  const titleBox={at:{x:center.x-titleWidth/2,y:center.y-titleHeight/2},width:titleWidth,height:titleHeight,rotation:0};
  const overview:SectionOverview={fontFamily:section.fontFamily,maxZoom:Math.min(220/width,160/height),frame:[frame],
    picks:[border,{box:titleBox,shape:"rect"}],center,rows,size,width:titleWidth,color,darkColor};
  return {id,drawing:"section",section:overview,items,bounds,picks:[
    border,
    {box:{at:section.at,width,height:header,rotation:0},shape:"rect"},
  ]};
}
