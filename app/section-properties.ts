import {localized,tr} from "./i18n.ts";
import type {BoardDocument} from "../core/document.ts";
import {DEFAULT_SECTION_TITLE,SECTION_DESCRIPTION_LIMIT,SECTION_TITLE_LIMIT} from "../core/section.ts";
import type {SectionObject} from "../core/section.ts";
import type {EditorSession} from "../session/editor.ts";
import {propertyChoice,propertySection} from "./property-choices.ts";
import {liveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";
import {limitTextInput} from "./text-editor.ts";

const shades=localized(()=>([["blue",tr("蓝色")],["teal",tr("青色")],["amber",tr("琥珀色")],["violet",tr("紫色")],["slate",tr("灰色")]] as const));

export function sectionProperties(editor:EditorSession,item:SectionObject,enabled:()=>boolean){
  const form=document.createElement("form");form.className="transform";
  const live=liveProperties(editor,form,enabled),section=(doc:BoardDocument)=>doc.objects[item.id] as SectionObject;
  const content=propertySection(form,tr("区域框"));
  const title=propertyWidget(content,{kind:"input",name:"section-title",label:tr("区域标题"),caption:tr("区域标题"),
    placeholder:DEFAULT_SECTION_TITLE,className:"flat-input"},form).querySelector("input")!;
  limitTextInput(title,SECTION_TITLE_LIMIT);
  live.input(title,"修改区域标题",d=>section(d).title,d=>({...section(d),title:title.value}));
  const description=propertyWidget(content,{kind:"textarea",name:"section-description",caption:tr("用途说明"),
    maxLength:SECTION_DESCRIPTION_LIMIT},form).querySelector("textarea")!;
  limitTextInput(description,SECTION_DESCRIPTION_LIMIT);
  live.input(description,"修改区域说明",d=>section(d).description,d=>({...section(d),description:description.value}));
  propertyWidget(content,{kind:"radio",caption:tr("区域颜色"),name:"section-color",values:shades,initial:item.color,change(field){
    const color=shades.find(([value])=>value===field.value)?.[0];
    if(color)live.write(field,"修改区域颜色",d=>({...section(d),color}),false);
  }},form);
  live.watch(()=>{for(const field of form.querySelectorAll<HTMLInputElement>('input[name="section-color"]'))
    field.checked=field.value===section(editor.doc).color;});
  const bg=propertyChoice(content,"section-background",tr("区域背景"),[["tint",tr("淡色")],["transparent",tr("无背景")]],
    item.transparent?"transparent":"tint",field=>live.write(field,"修改区域背景",d=>{
      const {transparent,...rest}=section(d);
      return field.value==="transparent"?{...rest,transparent:true}:rest;
    },false));
  live.watch(()=>{bg.value=section(editor.doc).transparent?"transparent":"tint";});
  return live;
}
