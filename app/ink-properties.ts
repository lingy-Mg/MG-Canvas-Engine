import {tr} from "./i18n.ts";
import type {BoardDocument,InkObject} from "../core/document.ts";
import {MAX_INK_WIDTH,MIN_INK_WIDTH,transformCompletedInk} from "../features/ink.ts";
import type {EditorSession} from "../session/editor.ts";
import {liveColor,liveSwatches} from "./property-color.ts";
import {inkColors} from "./ink-toolbar.ts";
import {customFields,numberPresets,propertySection} from "./property-choices.ts";
import {liveProperties} from "./property-draft.ts";

export function inkProperties(editor:EditorSession,item:InkObject,enabled:()=>boolean,desktop=false){
  const form=document.createElement("form");form.className="transform";
  const live=liveProperties(editor,form,enabled),appearance=propertySection(form,tr("笔迹样式"));
  const ink=(d:BoardDocument)=>d.objects[item.id] as InkObject;
  const width=(d:BoardDocument)=>ink(d).baseWidth;
  const resize=(d:BoardDocument,baseWidth:number)=>transformCompletedInk(ink(d),{...ink(d),baseWidth},0,1);
  const paint=(d:BoardDocument,color:string)=>transformCompletedInk(ink(d),{...ink(d),color},0,1);
  if(desktop){
    liveSwatches(live,appearance,"fill",tr("笔迹"),inkColors,()=>ink(editor.doc).color,paint);
    numberPresets(appearance,live,editor,tr("笔宽"),[1,2,4,8,16],width,resize);
  }
  const detail=desktop?customFields(appearance,"ink",tr("自定义笔迹")):appearance;
  live.number(detail,"selectedInkWidth",tr("基础笔宽"),width,resize,MIN_INK_WIDTH,MAX_INK_WIDTH,false,desktop?1:undefined);
  liveColor(live,()=>editor.doc,detail,"selectedInkColor",tr("颜色"),d=>ink(d).color,paint);
  return live;
}
