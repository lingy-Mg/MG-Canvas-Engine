import type {BoardObject,Id} from "../core/document.ts";
import {canStyleOutline,commonOutline,planOutline} from "../features/selection-appearance.ts";
import type {EditorSession} from "../session/editor.ts";
import {tr} from "./i18n.ts";
import {propertyChoice} from "./property-choices.ts";
import type {LiveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";

export function outlineProperties(grid:HTMLElement,live:LiveProperties,editor:EditorSession,ids:readonly Id[]){
  if(!ids.length||!ids.every(id=>canStyleOutline(editor.doc.objects[id])))return;
  const choice=propertyChoice(grid,"outlinePattern",tr("线型"),[["solid",tr("实线")],["dashed",tr("虚线")]],"solid",
    input=>live.write(input,"修改线型",doc=>planOutline(doc,ids,choice.value),false));
  live.watch(()=>{choice.value=commonOutline(editor.doc,ids);});
}

export function roundEnds(grid:HTMLElement,live:LiveProperties,ids:readonly Id[]){
  const button=propertyWidget(grid,{kind:"action",label:tr("全圆角"),run:()=>live.write(button,"全圆角",doc=>{
    const changes=new Map<Id,BoardObject>();
    for(const id of ids){
      const s=doc.objects[id];
      if(s.kind!=="shape"||s.shape!=="rect")return;
      const cornerRadius=Math.min(s.width,s.height)/2;
      if(s.cornerRadius!==cornerRadius)changes.set(id,{...s,cornerRadius});
    }
    return changes;
  },false)});
}
