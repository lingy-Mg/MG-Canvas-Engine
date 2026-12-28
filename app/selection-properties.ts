import {tr} from "./i18n.ts";
import type {BoardDocument,Id} from "../core/document.ts";
import {SelectionProperties} from "../features/selection-appearance.ts";
import {resizeWireframe,wireframeHeader,wireframeInfo} from "../features/wireframes.ts";
import {MAX_TEXT_LENGTH} from "../features/plain-text.ts";
import {propertyWidget} from "./property-view.ts";
import type {EditorSession} from "../session/editor.ts";
import {standaloneInk} from "../platform/theme.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";
import {fillPresets,liveColor,liveSwatches,strokePresets,textPaintControls} from "./property-color.ts";
import {propertySection} from "./property-choices.ts";
import {liveProperties} from "./property-draft.ts";
import {outlineProperties} from "./outline-properties.ts";
import {topicAppearanceControls} from "./topic-properties.ts";
import {mindFontSlot} from "./mind-inspector.ts";

export function selectionProperties(editor:EditorSession,enabled:()=>boolean,topics?:ReadonlyMap<Id,readonly Id[]>,desktop=false,theme:WorkspaceTheme="light"){
  const form=document.createElement("form");form.className="transform";
  const live=liveProperties(editor,form,enabled);
  const models=new WeakMap<BoardDocument,SelectionProperties>();
  function model(d:BoardDocument){
    let value=models.get(d);
    if(!value){value=new SelectionProperties(editor,d);models.set(d,value);}
    return value;
  }
  if(topics){
    form.classList.add("mind-style","mind-inspector");
    const section=propertySection(form,tr("节点外观"));section.className="topic-section-body";
    if(desktop)mindFontSlot(section,"appearance");
    topicAppearanceControls(editor,topics,live,section,undefined,desktop);
    return live;
  }
  const original=model(editor.doc);
  if(!original.fields.length)return live;
  const frame=wireframeInfo(editor.doc,editor.selectedGroup);
  if(frame&&frame.ids.every(id=>!editor.isHidden(id))){
    const section=propertySection(form,tr("原型外框"));
    const bar=wireframeHeader(editor.doc,frame.group);
    if(bar?.text){
      const {id}=bar.text,caption=bar.variant==="browser"?tr("地址栏"):tr("窗口标题");
      const row=propertyWidget(section,{kind:"input",name:"wireframeText",label:caption,caption,className:"flat-input"});
      row.style.gridColumn="1 / -1";
      const field=row.querySelector("input")!;
      field.spellcheck=false;
      field.maxLength=Math.max(bar.text.text.length,MAX_TEXT_LENGTH);
      live.input(field,tr("编辑")+caption,doc=>{
        const item=doc.objects[id];return item?.kind==="text"?item.text:undefined;
      },doc=>{
        const item=doc.objects[id];return item?.kind==="text"?{...item,text:field.value}:undefined;
      });
    }
    const read=(d:BoardDocument)=>wireframeInfo(d,frame.group);
    live.number(section,"wireframeWidth",tr("宽度"),d=>read(d)?.box.width,(d,n)=>{
      const current=read(d);return current&&resizeWireframe(current,n,current.box.height);
    },frame.minWidth,1e6,true,1);
    live.number(section,"wireframeHeight",tr("高度"),d=>read(d)?.box.height,(d,n)=>{
      const current=read(d);return current&&resizeWireframe(current,current.box.width,n);
    },frame.minHeight,1e6,true,1);
    const followRow=propertyWidget(section,{kind:"switch",name:"wireframeFollow",caption:tr("内容跟随")},form);
    const clipRow=propertyWidget(section,{kind:"switch",name:"wireframeClip",caption:tr("内容裁剪")},form);
    const follow=followRow.querySelector("input")!,clip=clipRow.querySelector("input")!;
    followRow.title=tr("完整放入的对象随外框移动，完全拖出即可分离");
    live.watch(()=>{
      const settings=read(editor.doc)?.outline.wireframe;
      follow.checked=!!settings;clip.checked=!!settings?.clip;clip.disabled=!settings;
      clipRow.title=settings?tr("隐藏超出内容区的部分，关闭后恢复显示"):tr("先开启内容跟随");
    });
    follow.addEventListener("change",()=>live.write(follow,tr("内容跟随"),d=>{
      const current=read(d);if(!current)return;
      const {wireframe,...outline}=current.outline;
      return follow.checked?{...outline,wireframe:{contents:[]}}:outline;
    },false));
    clip.addEventListener("change",()=>live.write(clip,tr("内容裁剪"),d=>{
      const outline=read(d)?.outline;if(!outline?.wireframe)return;
      return {...outline,wireframe:{contents:outline.wireframe.contents,...(clip.checked?{clip:true as const}:{})}};
    },false));
  }
  const grid=propertySection(form,tr("共同外观"));
  outlineProperties(grid,live,editor,original.appearanceIds);
  for(const field of original.fields){
    const read=(d:BoardDocument)=>model(d).fields.find(f=>f.key===field.key)?.value;
    const change=(d:BoardDocument,value:string|number)=>model(d).plan(new Map([[field.key,value]]));
    if(field.numeric){
      const step=field.key==="lineWidth"?0.25:1;
      const input=live.number(grid,field.key,field.label,d=>read(d) as number|undefined,change,field.min,field.max,false,desktop?step:undefined);
      live.watch(()=>{input.placeholder=read(editor.doc)===undefined?tr("不同值"):"";});
    }else if(field.key==="textColor"){
      function ink(d:BoardDocument){
        const value=read(d) as string|undefined;
        if(value!=="auto")return value;
        // Automatic ink can differ between light and dark text backgrounds.
        let common:string|undefined;
        for(const id of editor.selectedIds){
          const text=d.objects[id];if(text.kind!=="text")return;
          const current=standaloneInk(text,theme);
          if(common&&common!==current)return;
          common=current;
        }
        return common;
      }
      if(desktop)textPaintControls(live,()=>editor.doc,grid,field.key,ink,d=>read(d)==="auto",(d,color)=>change(d,color??"auto"));
      else liveColor(live,()=>editor.doc,grid,field.key,field.label,ink,change,{placeholder:tr("不同值")});
    }else{
      const fill=field.key==="fill",color=(d:BoardDocument)=>read(d) as string|undefined;
      liveColor(live,()=>editor.doc,grid,field.key,field.label,color,change,{placeholder:tr("不同值"),allowTransparent:fill});
      if(desktop)liveSwatches(live,grid,fill?"fill":"stroke",field.label,fill?fillPresets:strokePresets,()=>color(editor.doc),change);
    }
  }
  return {...live,syncTheme(next:WorkspaceTheme){theme=next;live.sync();}};
}
