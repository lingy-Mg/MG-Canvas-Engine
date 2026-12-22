import {tr} from "./i18n.ts";
import {propertyWidget} from "./property-view.ts";
import {isHexPaint,type BoardDocument,type BoardObject,type TextObject} from "../core/document.ts";
import {automaticTextColor} from "../core/text-style.ts";
import type {TextWeight} from "../core/text-style.ts";
import {textFrame} from "../features/plain-text.ts";
import {planTextStyle} from "../features/standalone.ts";
import {standaloneInk} from "../platform/theme.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";
import type {EditorSession} from "../session/editor.ts";
import {fontPicker} from "./font-picker.ts";
import {customFields,numberPresets,propertyChoice,propertySection} from "./property-choices.ts";
import {fillPresets,liveColor,liveSwatches,textPaintControls} from "./property-color.ts";
import {liveProperties} from "./property-draft.ts";

export function textProperties(editor:EditorSession,item:TextObject,enabled:()=>boolean,theme:WorkspaceTheme,desktop=false){
  const form=document.createElement("form");form.className="transform text-properties";
  let preview:TextObject|undefined;
  const live=liveProperties(editor,form,enabled),text=(d:BoardDocument)=>preview&&d===editor.doc?preview:d.objects[item.id] as TextObject;
  function syncDraft(draft?:BoardObject){
    const next=draft?.kind==="text"&&draft.id===item.id?draft:undefined;
    if(next!==preview){preview=next;live.sync();}
  }
  const change=(d:BoardDocument,patch:Partial<Parameters<typeof planTextStyle>[1]>)=>{
    const s=text(d);return planTextStyle(s,{width:s.width,align:s.align,color:s.color,fontSize:s.fontSize,...patch});
  };
  const family=fontPicker(form,item.fontFamily??"system",i=>live.write(i,"修改字体",d=>change(d,{fontFamily:family.value}),false));
  const top=propertySection(form,tr("文字样式"));
  const fontSize=(d:BoardDocument)=>text(d).fontSize,resize=(d:BoardDocument,fontSize:number)=>change(d,{fontSize});
  if(desktop)numberPresets(top,live,editor,tr("字号"),[12,16,20,24,32],fontSize,resize);
  const align=propertyChoice(top,"textAlign",tr("文字对齐"),[["left",tr("居左")],["center",tr("居中")],["right",tr("居右")]],item.align,
    i=>live.write(i,"修改文字对齐",d=>change(d,{align:align.value}),false));
  const style=desktop?customFields(top,"text-type",tr("自定义文字")):top;
  live.number(style,"textSize",tr("字号"),fontSize,resize,6,160,false,desktop?1:undefined);
  const italic=propertyWidget(style,{kind:"switch",name:"textItalic",caption:tr("斜体")}).querySelector("input")!;
  italic.addEventListener("change",()=>live.write(italic,"修改斜体",d=>change(d,{italic:italic.checked}),false));
  const weight=propertyChoice(style,"textWeight",tr("字重"),[["400",tr("常规")],["500",tr("中等")],["600",tr("半粗")],["700",tr("粗体")]],String(item.fontWeight??500),
    i=>live.write(i,"修改字重",d=>change(d,{fontWeight:Number(weight.value) as TextWeight}),false));
  const frame=desktop?propertySection(form,tr("文字框")):style;
  const mode=propertyChoice(frame,"textHeightMode",tr("高度方式"),[["fit",tr("随文字")],["fixed",tr("固定高度")]],item.heightMode??"fit",
    i=>live.write(i,"修改文字框高度方式",d=>change(d,{heightMode:mode.value,height:textFrame(text(d)).height}),false));
  live.watch(()=>{
    const s=text(editor.doc);mode.value=s.heightMode??"fit";family.set(s.fontFamily??"system");
    italic.checked=Boolean(s.italic);weight.value=String(s.fontWeight??500);align.value=s.align;
  });
  const ink=(d:BoardDocument)=>standaloneInk(text(d),theme);
  if(desktop){
    const doc=()=>editor.doc;
    textPaintControls(live,doc,style,"textInk",ink,d=>automaticTextColor(text(d)),
      (d,color)=>change(d,color?{colorMode:"custom",color}:{colorMode:"auto"}));
    const background=(d:BoardDocument)=>text(d).background??"transparent";
    liveSwatches(live,frame,"fill",tr("底色"),fillPresets,()=>background(doc()),(d,v)=>change(d,{background:v}));
    liveColor(live,doc,customFields(frame,"text-paper",tr("自定义背景")),"textBackground",tr("底色"),background,
      (d,v)=>v==="transparent"||isHexPaint(v)?change(d,{background:v}):undefined,{allowTransparent:true});
    return {...live,syncDraft,syncTheme(value:WorkspaceTheme){theme=value;live.sync();}};
  }
  const paints=propertySection(form,tr("颜色与背景"));
  let custom=automaticTextColor(item)?undefined:item.color,solid=item.background??"#ffffff";
  const inkMode=propertyChoice(paints,"textInkMode",tr("文字颜色"),[["auto",tr("自动")],["custom",tr("自选")]],automaticTextColor(item)?"auto":"custom",
    i=>live.write(i,"修改文字颜色",d=>change(d,{colorMode:inkMode.value,color:custom??ink(d)}),false));
  const color=liveColor(live,()=>editor.doc,paints,"textInk",tr("字色"),ink,(d,color)=>change(d,{colorMode:"custom",color}));
  const bgMode=propertyChoice(paints,"textBackgroundMode",tr("文字框背景"),[["transparent",tr("透明")],["solid",tr("纯色")]],item.background?"solid":"transparent",
    i=>live.write(i,"修改文字框背景",d=>change(d,{background:bgMode.value==="solid"?solid:"transparent"}),false));
  const bg=liveColor(live,()=>editor.doc,paints,"textBackground",tr("底色"),d=>text(d).background??solid,(d,background)=>change(d,{background}));
  function sync(){
    const s=text(editor.doc);
    inkMode.value=automaticTextColor(s)?"auto":"custom";if(inkMode.value==="custom")custom=s.color;
    bgMode.value=s.background?"solid":"transparent";if(s.background)solid=s.background;
    bg.input.disabled=bg.picker.disabled=!s.background;
  }
  live.watch(sync);
  return {...live,syncTheme(value:WorkspaceTheme){theme=value;color.sync(ink(editor.doc));}};
}
