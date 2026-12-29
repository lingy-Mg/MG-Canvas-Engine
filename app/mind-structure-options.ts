import {localized,tr} from "./i18n.ts";
import type {BoardDocument,MindMap,SelectableMindLayout} from "../core/document.ts";
import {MAX_MIND_GRID_COLUMNS,STRUCTURE_CHOICES} from "../core/mind-structure.ts";
import type {MindStructureOptions} from "../core/mind-structure.ts";
import type {EditorSession} from "../session/editor.ts";
import type {LiveProperties} from "./property-draft.ts";
import {propertyWidget} from "./property-view.ts";
import {layoutOverrides,resetLayoutOptions} from "./mind-inspector-state.ts";
import {mindMeasure} from "./mind-inspector.ts";

export const mindLayoutLabels=localized(()=>({
  left:tr("向左"),balanced:tr("双向"),right:tr("向右"),tree:tr("树形图"),logic:tr("逻辑图"),
  org:tr("组织结构图"),bracket:tr("括号图"),grid:tr("网格"),
  fishbone:tr("鱼骨图"),timeline:tr("时间轴"),
} satisfies Record<SelectableMindLayout,string>));

export const gridColumnChoices=localized(()=>([
  ["",tr("自动")],...Array.from({length:MAX_MIND_GRID_COLUMNS},(_,i)=>[String(i+1),`${i+1}${tr(" 列")}`] as const),
] as const));

type Key=keyof MindStructureOptions;
export function structureOptionControls(editor:EditorSession,live:LiveProperties,parent:HTMLElement,
  read:(doc:BoardDocument)=>MindMap|undefined,write:(doc:BoardDocument,key:Key,value:MindStructureOptions[Key])=>MindMap|undefined,
  reveal:()=>void,prefix=""){
  function change(field:HTMLElement,label:string,key:Key,value:MindStructureOptions[Key]){
    if(live.write(field,label,d=>write(d,key,value),false))reveal();
  }
  const current=read(editor.doc),heading=parent.closest(".mi-group")?.querySelector<HTMLElement>(".mi-heading");
  if(current&&heading){
    const {id,rootId}=current,get=(doc:BoardDocument)=>doc.objects[id] as MindMap;
    const label=tr("恢复当前布局的默认设置");
    const reset=propertyWidget(heading,{kind:"action",label:tr("恢复默认"),title:label,glyph:"reset",className:"mi-reset",
      run:()=>{
        if(!live.write(reset,label,d=>resetLayoutOptions(get(d),rootId),false))return;
        reveal();
        if(reset.hidden){
          const group=heading.closest(".mi-group");
          const target=group?.querySelector<HTMLElement>('details:not([open])>summary,[name=branchStructure]:checked,[name=mindLayout]:checked,select[name=mindLayout]');
          target?.focus({preventScroll:true});
        }
      }});
    live.watch(()=>{reset.hidden=!layoutOverrides(get(editor.doc),rootId).length;});
  }
  function setting<K extends keyof typeof STRUCTURE_CHOICES>(layout:MindMap["layout"],key:K,caption:string,labels:readonly string[]){
    const values=STRUCTURE_CHOICES[key].map((value,i)=>[value,labels[i]] as const),fallback=values[0][0];
    // Keep the default centered in the document and the left option on the left in the control.
    if(key==="gridAlignment")[values[0],values[1]]=[values[1],values[0]];
    const currentValue=(map:MindMap|undefined)=>key==="fishboneDirection"?map?.fishboneDirection:map?.structureOptions?.[key];
    const group=propertyWidget(parent,{kind:"radio",name:prefix+key,caption,values,initial:currentValue(read(editor.doc))??fallback,
      change:input=>{if(input.checked)change(input,"修改"+caption,key,input.value===fallback?undefined:input.value as MindStructureOptions[K]);}});
    live.watch(()=>{
      const current=read(editor.doc);group.hidden=current?.layout!==layout;
      const value=currentValue(current)??fallback;
      for(const input of group.querySelectorAll("input"))input.checked=input.value===value;
    });
  }
  setting("fishbone","fishboneDirection",tr("分支方向"),[tr("向左展开"),tr("向右展开")]);
  setting("fishbone","fishboneFlow",tr("鱼骨排布"),[tr("上下交替"),tr("仅上方"),tr("仅下方")]);
  setting("tree","treeDirection",tr("树干方向"),[tr("向右展开"),tr("向左展开")]);
  setting("logic","logicDirection",tr("逻辑方向"),[tr("从左到右"),tr("从右到左")]);
  setting("bracket","bracketDirection",tr("括号方向"),[tr("向右归组"),tr("向左归组")]);
  setting("org","orgDirection",tr("层级方向"),[tr("自上而下"),tr("自下而上")]);
  setting("timeline","timelineFlow",tr("轴向"),[tr("横向交替"),tr("横向单侧"),tr("纵向")]);
  setting("timeline","timelineScale",tr("时间间隔"),[tr("按实际天数"),tr("日期等距")]);
  const tickField=document.createElement("div");tickField.className="transform-fields appearance-fields";parent.append(tickField);
  const ticks=propertyWidget(tickField,{kind:"select",name:prefix+"timelineTicks",caption:tr("日历刻度"),
    values:[["auto",tr("自动")],["day",tr("按日")],["week",tr("按周")],["month",tr("按月")],["quarter",tr("按季度")],["year",tr("按年")]]}).querySelector("select")!;
  ticks.addEventListener("change",()=>change(ticks,"修改日历刻度","timelineTicks",
    ticks.value==="auto"?undefined:ticks.value as MindStructureOptions["timelineTicks"]));
  live.watch(()=>{
    const current=read(editor.doc);
    tickField.hidden=current?.layout!=="timeline"||current.structureOptions?.timelineScale==="equal";
    ticks.value=current?.structureOptions?.timelineTicks??"auto";
  });
  setting("grid","gridAlignment",tr("卡片对齐"),[tr("居中"),tr("左对齐"),tr("右对齐")]);
  const gridSection=document.createElement("div");gridSection.className="mind-options appearance-fields";parent.append(gridSection);
  const columns=mindMeasure(gridSection,live,{kind:"topic-measure",sample:"columns",name:prefix+"gridColumns",
    caption:tr("网格列数"),min:1,max:MAX_MIND_GRID_COLUMNS,presets:[1,2,3,4]},
    ()=>({value:read(editor.doc)?.structureOptions?.gridColumns}),
    (field,value)=>change(field,"修改网格列数","gridColumns",value));
  const restore=columns.querySelector<HTMLButtonElement>(".mind-reset")!;
  restore.title=tr("网格列数")+" · "+tr("自动");restore.setAttribute("aria-label",restore.title);
  restore.addEventListener("click",()=>change(restore,"修改网格列数","gridColumns",undefined));
  live.watch(()=>{
    const current=read(editor.doc);gridSection.hidden=current?.layout!=="grid";
    restore.disabled=current?.structureOptions?.gridColumns===undefined;
  });
}
