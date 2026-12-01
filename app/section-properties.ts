import type {BoardDocument} from "../core/document.ts";
import {DEFAULT_SECTION_TITLE,SECTION_DESCRIPTION_LIMIT,SECTION_MAX_SIZE,SECTION_MIN,SECTION_TITLE_LIMIT} from "../core/section.ts";
import type {SectionObject} from "../core/section.ts";
import type {EditorSession} from "../session/editor.ts";
import {moveObjects} from "../session/transform.ts";
import {planBoardMove} from "../scene/section-move.ts";
import {propertySection} from "./property-choices.ts";
import {liveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";
import {limitTextInput} from "./text-editor.ts";

const shades=[["blue","蓝色"],["teal","青色"],["amber","琥珀色"],["violet","紫色"],["slate","灰色"]] as const;

export function sectionProperties(editor:EditorSession,item:SectionObject,enabled:()=>boolean){
  const form=document.createElement("form");form.className="transform";
  const live=liveProperties(editor,form,enabled),section=(doc:BoardDocument)=>doc.objects[item.id] as SectionObject;
  const content=propertySection(form,"区域框"),geometry=propertySection(form,"位置与尺寸");
  const title=propertyWidget(content,{kind:"input",name:"section-title",label:"区域标题",caption:"区域标题",
    placeholder:DEFAULT_SECTION_TITLE,className:"flat-input"},form).querySelector("input")!;
  limitTextInput(title,SECTION_TITLE_LIMIT);
  live.input(title,"修改区域标题",d=>section(d).title,d=>({...section(d),title:title.value}));
  const description=propertyWidget(content,{kind:"textarea",name:"section-description",caption:"用途说明",
    maxLength:SECTION_DESCRIPTION_LIMIT},form).querySelector("textarea")!;
  limitTextInput(description,SECTION_DESCRIPTION_LIMIT);
  live.input(description,"修改区域说明",d=>section(d).description,d=>({...section(d),description:description.value}));
  propertyWidget(content,{kind:"radio",caption:"区域颜色",name:"section-color",values:shades,initial:item.color,change(field){
    const color=shades.find(([value])=>value===field.value)?.[0];
    if(color)live.write(field,"修改区域颜色",d=>({...section(d),color}),false);
  }},form);
  live.watch(()=>{for(const field of form.querySelectorAll<HTMLInputElement>('input[name="section-color"]'))
    field.checked=field.value===section(editor.doc).color;});
  for(const [key,caption] of [["x","X"],["y","Y"]] as const)
    live.number(geometry,key,caption,d=>section(d).at[key],(d,n)=>
      moveObjects(planBoardMove(d,[item.id],editor.hiddenIds),{x:0,y:0,[key]:n-section(d).at[key]}),undefined,undefined,true);
  for(const [key,caption] of [["width","W 宽度"],["height","H 高度"]] as const)
    live.number(geometry,key,caption,d=>section(d)[key],(d,n)=>({...section(d),[key]:n}),SECTION_MIN[key],SECTION_MAX_SIZE,true);
  return {live,content,geometry};
}
