import {boxBounds} from "../core/geometry.ts";
import {DEFAULT_SECTION_TITLE} from "../core/section.ts";
import type {SectionObject} from "../core/section.ts";
import {sectionHeaderHeight} from "../features/sections.ts";
import {textRows} from "../features/text-layout.ts";
import type {DrawGroup,Primitive} from "./board.ts";

const colors={
  slate:["#738298","#7c8ca3","#33455c","#d2deee"],
  blue:["#5b83c6","#7299db","#254b85","#c5dbff"],
  teal:["#428d84","#60b4a8","#225d57","#b9eee5"],
  amber:["#ac7944","#c2945f","#794916","#f3d7b2"],
  violet:["#8f72b8","#a68bce","#65448b","#ead7ff"],
} as const;

export function projectSection(section:SectionObject):DrawGroup{
  const {id,at:{x,y},width,height}=section;
  const [stroke,darkStroke,color,darkColor]=colors[section.color];
  const header=sectionHeaderHeight(section),textWidth=width-32;
  const bounds=boxBounds(section),{min,max}=bounds;
  const divider=[{x,y:y+header},{x:x+width,y:y+header}];
  const items:Primitive[]=[
    {kind:"box",box:section,shape:"rect",radius:9,stroke,darkStroke,strokeWidth:1.4,
      fill:stroke+"10",darkFill:darkStroke+"18"},
    {kind:"path",points:divider,width:1,color:stroke+"55",darkColor:darkStroke+"61"},
  ];
  const captions=[
    {text:section.title.trim()||DEFAULT_SECTION_TITLE,size:17,weight:700,y:y+18},
    {text:section.description.replace(/\s+/gu," ").trim(),size:12,weight:500,y:y+38},
  ];
  for(const {text:caption,size,weight,y} of captions){
    if(!caption)continue;
    const [text]=textRows(caption,textWidth,size,{maxLines:1,flowLabel:true});
    if(text)items.push({kind:"text",at:{x:x+16,y},text,size,weight,color,darkColor,align:"left",maxWidth:textWidth});
  }
  return {id,section:true,items,bounds,picks:[
    {points:[min,{x:max.x,y:min.y},max,{x:min.x,y:max.y},min],hitPad:1},
    {box:{at:section.at,width,height:header,rotation:0},shape:"rect"},
  ]};
}
