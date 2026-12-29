import {englishMode,optionLabel,tr} from "./i18n.ts";
import {propertyWidget} from "./property-view.ts";
import {propertyChoice,topicAlignmentChoices} from "./property-choices.ts";
import {canvasSiblings,commonTopicAlignment,planTopicAlignment} from "../features/mindmap.ts";
import {changeTopicLevel,levelDrop,withBalancedSides,withVisibleDepth} from "../features/mindmap-levels.ts";
import {canvasOrder} from "../features/mindmap-navigation.ts";
import {isDirectionalMindLayout,isHexPaint,MAX_TOPIC_STROKE,MAX_TOPIC_WIDTH,MIN_TOPIC_WIDTH} from "../core/document.ts";
import {MAX_CALENDAR_DATE,MIN_CALENDAR_DATE} from "../core/calendar-date.ts";
import type {BoardDocument,Id,MindMap,TopicAppearance} from "../core/document.ts";
import {branchSelection} from "../features/mindmap-branches.ts";
import {foldTopic,MIND_THEMES,parentIndex,reorderTopic,withBranchLayout,withBranchOption,withMindStructureOption,withMindStyle,withTopicAppearances,withTopicDate,withTopicSide} from "../features/mindmap.ts";
import type {TopicRef,TopicRelation} from "../features/mindmap.ts";
import {completedTopicIds,topicCompletionAction} from "../features/mindmap-completion.ts";
import {mindGapLimited,topicStructureView,topicUnderlined} from "../features/mindmap-layout.ts";
import {MIND_PRESETS,mindDensity,mindSpacing,withMindDensity,withMindSpacing} from "../features/mindmap-density.ts";
import {branchStructureView} from "../features/mindmap-mixed.ts";
import type {LocalTopic} from "../features/mindmap-layout.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";
import {topicPaint} from "../scene/board.ts";
import {planMapOrigin} from "../session/transform.ts";
import type {EditorSession} from "../session/editor.ts";
import {liveProperties,numericInput} from "./property-draft.ts";
import type {LiveProperties} from "./property-draft.ts";
import {fillPresets,propertyColor,liveSwatches,strokePresets} from "./property-color.ts";
import type {ObjectSection} from "./text-format-bar.ts";
import {mindLayoutLabels,structureOptionControls} from "./mind-structure-options.ts";
import {mindDraftField,mindFontSlot,mindGroup,mindLayoutPreview,mindMeasure,mindPair} from "./mind-inspector.ts";
import {mindDepthState} from "./mind-inspector-state.ts";

function levelControls(editor:EditorSession,map:MindMap,live:LiveProperties,body:HTMLElement,ref:TopicRef,reveal:(ref:TopicRef)=>void){
  const topic=map.topics[ref.topicId];
  if(!topic.childIds.length)return;
  const section=document.createElement("div");section.className="mind-levels";body.append(section);
  const field=document.createElement("div");field.className="transform-fields appearance-fields";section.append(field);
  let state=mindDepthState(map,topic.id),topics=map.topics;
  const presets=[tr("仅本主题"),tr("显示一级分支"),tr("显示两级分支"),tr("显示三级分支")];
  const levelName=(n:number)=>presets[n]??(englishMode?`${n} levels`:`显示 ${n} 级分支`);
  // A final cut at the last leaf is identical to "Expand all". Deep outlines
  // use a numeric draft instead of building one DOM option per generation.
  const limit=Math.min(state.deepest-1,12);
  const values:[string,string][]=[["",tr("自定义展开")]];
  for(let i=0;i<=limit;i++)values.push([String(i),levelName(i)]);
  if(state.deepest>limit+1){
    if(Number(state.choice)>limit)values.push([state.choice,levelName(Number(state.choice))]);
    values.push(["custom",tr("指定层级")+"…"]);
  }
  values.push(["all",tr("全部展开")]);
  const control=propertyWidget(field,{kind:"select",name:"mindDepth",caption:tr("展开层级"),values});
  const input=control.querySelector("select")!,count=document.createElement("small");
  count.className="mi-depth-count";control.querySelector("span")!.append(count);
  input.options[0].disabled=true;
  const sync=()=>{
    const current=editor.doc.objects[map.id] as MindMap;
    if(topics!==current.topics){topics=current.topics;state=mindDepthState(current,topic.id);}
    input.options[0].hidden=state.choice!=="";
    input.value=state.choice;
    const ratio=state.visible+"/"+state.total;
    count.textContent=englishMode?ratio+" visible":"可见 "+ratio;
    count.title=tr("可见主题")+" "+ratio;
    input.setAttribute("aria-description",count.title);
  };
  live.watch(sync);
  const run=(label:string,change:(m:MindMap)=>MindMap)=>{
    if(!live.current())return;
    const current=editor.doc.objects[map.id] as MindMap,next=change(current);
    if(current!==next&&editor.commitEdit({label,patches:[{op:"putObject",value:next}]},editor.generation))reveal(ref);
  };
  function apply(depth:number|undefined){
    run(tr("展开层级"),m=>withVisibleDepth(m,topic.id,depth));
    if(live.current())sync();
  }
  if(state.deepest>limit+1){
    const range="0–"+state.deepest;
    const customRow=propertyWidget(field,{kind:"number",name:"mindExactDepth",caption:tr("指定层级"),min:0,max:state.deepest});
    const custom=customRow.querySelector("input")!;
    custom.placeholder=range;custom.inputMode="numeric";customRow.hidden=true;
    mindDraftField(live,custom,()=>{
      if(custom.validity.valid&&Number.isSafeInteger(custom.valueAsNumber))apply(custom.valueAsNumber);
    },()=>{customRow.hidden=true;control.hidden=false;sync();});
    input.addEventListener("change",()=>{
      if(input.value!=="custom"||!live.current())return;
      custom.value="";control.hidden=true;customRow.hidden=false;custom.focus();
    });
  }
  input.addEventListener("change",()=>{
    if(input.value&&input.value!=="custom")apply(input.value==="all"?undefined:Number(input.value));
  });
  const layout=ref.topicId===map.rootId?map.layout:topic.branchStructure?.layout;
  if(isDirectionalMindLayout(layout)&&topic.childIds.length>=2){
    const label=layout==="balanced"?tr("均衡两侧"):tr("切换为双向并均衡");
    propertyWidget(section,{kind:"action",label,glyph:"distribute-x",title:label+" · "+tr("按分支高度分配左右位置，保持大纲顺序"),
      run:()=>run(label,m=>withBalancedSides(m,topic.id))}).dataset.topicAction="balance";
  }
}

export function liteMindLayoutControls(editor:EditorSession,map:MindMap,live:LiveProperties,layout:HTMLElement,reveal:(ref:TopicRef)=>void){
  const get=(d:BoardDocument)=>d.objects[map.id] as MindMap;
  const ref={mapId:map.id,topicId:map.rootId};
  layout.classList.add("mind-inspector","mind-inspector-body","mi-lite");
  const choices=mindGroup(layout,"layout",tr("整图布局"));
  const field=document.createElement("div");
  field.className="transform-fields appearance-fields mind-layout-select";choices.append(field);
  const input=propertyWidget(field,{kind:"select",name:"mindLayout",caption:tr("排列方式"),
    values:Object.entries(mindLayoutLabels)}).querySelector("select")!;
  live.watch(()=>{input.value=get(editor.doc).layout;});
  input.addEventListener("change",()=>{
    if(!live.current())return;
    const m=get(editor.doc),next=withMindStyle(m,input.value as MindMap["layout"],m.theme);
    if(next&&next!==m&&editor.commitEdit({label:"修改排列方式",patches:[{op:"putObject",value:next}]},editor.generation))reveal(ref);
  });
  structureOptionControls(editor,live,choices,get,(d,key,value)=>withMindStructureOption(get(d),key,value),()=>reveal(ref));
  mindLayoutAdjustments(editor,map,live,mindGroup(layout,"spacing",tr("间距与大小")));
  if(map.topics[map.rootId].childIds.length)
    levelControls(editor,map,live,mindGroup(layout,"levels",tr("显示层级")),ref,reveal);
}

function mindLayoutAdjustments(editor:EditorSession,map:MindMap,live:LiveProperties,layout:HTMLElement,showSpacing=true){
  const get=(d:BoardDocument)=>d.objects[map.id] as MindMap;
  const panel=document.createElement("div");panel.className="mind-adjustments";layout.append(panel);
  if(showSpacing&&isDirectionalMindLayout(map.layout)){
    const values=[["compact",tr("紧凑")],["default",tr("默认")],["loose",tr("宽松")]] as const;
    const group=propertyWidget(panel,{kind:"radio",name:"mindDensity",caption:tr("布局密度"),values,initial:mindDensity(map),
      change:input=>{
        if(!live.current()||!input.checked||input.value===mindDensity(get(editor.doc)))return;
        live.write(input,tr("修改布局密度"),d=>withMindDensity(get(d),input.value),false);
      }});
    const options=group.querySelectorAll("input");
    live.watch(()=>{
      const m=get(editor.doc);
      options.forEach((input,i)=>{
        const [mode,label]=values[i],value=mode==="default"?m.spacing:m.density?.[mode],base=MIND_PRESETS[mode].spacing;
        input.checked=mindDensity(m)===mode;
        const tuned=value!==undefined&&value!==base;
        input.parentElement!.toggleAttribute("data-tuned",tuned);
        const description=(tuned?tr("自定间距"):tr("节点间距"))+" "+(value??base);
        input.title=label+" · "+description;
        input.setAttribute("aria-description",description);
      });
    });
  }
  function adjustment(scale:boolean){
    const name=scale?"mindScale":"mindSpacing",caption=scale?tr("整图大小"):tr("节点间距"),min=scale?50:4,max=scale?200:80;
    const row=propertyWidget(panel,{kind:"mind-adjustment",name,caption,slider:scale?tr("整图大小滑块"):tr("节点间距滑块"),min,max,percent:scale});
    const slider=row.querySelector<HTMLInputElement>('[type="range"]')!,input=row.querySelector<HTMLInputElement>('[type="number"]')!;
    const reset=row.querySelector("button")!,label=row.querySelector("label")!;
    const read=(doc:BoardDocument)=>scale?Math.round((get(doc).scale??1)*100):mindSpacing(get(doc));
    const base=(m:MindMap)=>scale?100:MIND_PRESETS[mindDensity(m)].spacing;
    const plan=(m:MindMap,n:number)=>scale?withMindStyle(m,m.layout,m.theme,{scale:n/100}):withMindSpacing(m,n);
    const action=scale?tr("恢复整图大小"):tr("恢复本档间距");
    // A drag previews continuously in one undo step. A typed number remains a draft
    // until Enter or blur so entering 120 never resizes the map to an intermediate value.
    live.input(slider,"修改"+caption,read,d=>plan(get(d),slider.valueAsNumber));
    slider.addEventListener("keyup",()=>live.finish(slider));
    mindDraftField(live,input,()=>{
      const n=numericInput(input,true);
      if(n!==undefined&&Number.isFinite(n)&&n>=min&&n<=max&&n!==read(editor.doc))
        live.write(input,"修改"+caption,d=>plan(get(d),n),false);
    },()=>{input.value=String(read(editor.doc));});
    reset.addEventListener("click",()=>live.write(reset,action,d=>plan(get(d),base(get(d))),false));
    live.watch(()=>{
      const m=get(editor.doc),current=read(editor.doc),initial=base(m),custom=current!==initial;
      if(input.valueAsNumber!==current)input.value=String(current);
      row.style.setProperty("--value",(current-min)/(max-min)*100+"%");
      if(!scale)label.textContent=custom?tr("自定间距"):caption;
      const hint=!scale&&mindGapLimited(m)?" · "+tr("已保留最小间隙"):"";
      slider.title=caption+" "+current+(scale?"%":"")+hint;
      input.title=caption+" ("+min+"–"+max+(scale?"%":"")+")"+hint;
      slider.setAttribute("aria-valuetext",current+(scale?"%":"")+hint);
      reset.disabled=!custom;
      reset.title=action+" ("+initial+(scale?"%":"")+")";
      reset.setAttribute("aria-label",reset.title);
    });
  }
  if(showSpacing)adjustment(false);
  adjustment(true);
}

// Both scopes use the same layout gallery. Only an independent branch can return to inheritance.
function layoutGallery(parent:HTMLElement,live:LiveProperties,read:()=>MindMap,change:(layout:string)=>void,
  desktop:boolean,branch?:{id:Id;inherited:string}){
  const view=read(),layout=view.layout;
  const kind=branch?"branch":"layout",name=branch?"branchStructure":"mindLayout";
  const inherited=branch&&view.rootId!==branch.id;
  const title=branch?tr("分支布局")+(inherited?" · "+tr("继承"):""):tr("整图布局");
  const choices=mindGroup(parent,kind,title,{count:mindLayoutLabels[layout],fold:kind,open:!desktop});
  const caption=branch?tr("子分支结构"):tr("排列方式");
  const values=branch?{...mindLayoutLabels,"":tr("继承上层")+" · "+branch.inherited}:mindLayoutLabels;
  const group=propertyWidget(choices,{kind:"mind-choice",name,caption,values});
  if(desktop)mindLayoutPreview(choices.previousElementSibling!.querySelector<HTMLElement>(".mi-subtitle")!,live,read);
  const radios=group.querySelectorAll("input");
  live.watch(()=>{
    const current=read();
    for(const input of radios)input.checked=input.value===(branch&&current.rootId!==branch.id?"":current.layout);
  });
  for(const input of radios){
    input.addEventListener("change",()=>{
      if(input.checked&&live.current())change(input.value);
    });
  }
  // Keep the current settings in reach even while the gallery is folded.
  const options=document.createElement("div");
  options.className="mi-fields mi-layout-options";
  choices.closest(".mi-group")!.append(options);
  return options;
}

function mapStyleControls(editor:EditorSession,map:MindMap,live:LiveProperties,section:(key:string,title:string)=>HTMLElement,actions:TopicActions){
  const desktop=actions.desktopScopes;
  const layout=section("layout",tr("整图布局")),themeBody=section("theme",desktop?tr("脑图配色"):tr("主题与配色"));
  const get=(d:BoardDocument)=>d.objects[map.id] as MindMap;
  const options=layoutGallery(layout,live,()=>get(editor.doc),value=>{
    const m=get(editor.doc),next=withMindStyle(m,value as MindMap["layout"],m.theme);
    if(next&&next.layout!==m.layout&&editor.commitEdit({label:"修改"+tr("排列方式"),patches:[{op:"putObject",value:next}]},editor.generation))
      actions.revealLayout({mapId:m.id,topicId:m.rootId});
  },!!desktop);
  structureOptionControls(editor,live,options,get,(d,key,value)=>withMindStructureOption(get(d),key,value),
    ()=>actions.revealLayout({mapId:map.id,topicId:map.rootId}));
  mindLayoutAdjustments(editor,map,live,mindGroup(layout,"spacing",tr("间距与大小")),!desktop||map.topics[map.rootId].childIds.length>0);
  if(desktop)mindFontSlot(themeBody,"map");
  const theme=mindGroup(themeBody,"colors",tr("形状与配色"));
  theme.classList.add("mind-options");
  const skinLabel=desktop?tr("主题形状"):tr("主题皮肤"),paletteLabel=tr("分支色板");
  const paletteOf=(m:MindMap)=>MIND_THEMES.find(t=>t===m.theme)??"indigo";
  const skin=propertyChoice(theme,"mindSkin",skinLabel,[["rounded",englishMode?"Rounded":tr("圆角")],["square",tr("方角")],["capsule",tr("胶囊")]],map.skin??"rounded",input=>{
    live.write(input,"修改"+skinLabel,d=>{
      const m=get(d);return withMindStyle(m,m.layout,m.theme,{skin:input.value as MindMap["skin"]});
    },false);
  });
  const palette=propertyChoice(theme,"mindPalette",paletteLabel,[["spectrum",tr("缤纷")],["indigo",tr("靛蓝")],["mint",tr("薄荷")],["warm",tr("暖橙")]],paletteOf(map),input=>{
    live.write(input,"修改"+paletteLabel,d=>withMindStyle(get(d),get(d).layout,input.value),false);
  });
  live.watch(()=>{const m=get(editor.doc);skin.value=m.skin??"rounded";palette.value=paletteOf(m);});
  if(desktop)return {layout,themeBody};
  const origin=document.createElement("fieldset"),legend=document.createElement("legend"),position=document.createElement("div");
  origin.className="mind-choice";legend.textContent=tr("整图原点");position.className="transform-fields";
  for(const key of ["x","y"] as const)live.number(position,key,key.toUpperCase(),d=>get(d).origin[key],(d,n)=>{
    const m=get(d),at={...m.origin,[key]:n};return planMapOrigin(m,at.x,at.y);
  },undefined,undefined,true);
  origin.append(legend,position);layout.append(origin);
  return {layout,themeBody};
}

type TopicActions=Readonly<{
  picture?:(parent:HTMLElement,ref:TopicRef)=>void;
  desktopScopes?:boolean;
  note?:(ref:TopicRef)=>void;
  editing?:boolean;
  outlineMode?:"multiple"|"fixed";
  focus:(ref:TopicRef)=>void;rename:(ref:TopicRef)=>void;remove:(ref:TopicRef)=>void;pasteOutline:(ref:TopicRef)=>void;
  add:(ref:TopicRef,relation:TopicRelation)=>void;
  copyMarkdown:(ref:TopicRef)=>void;toMarkdown:(id:Id)=>void;
  complete:(ref:TopicRef,complete:boolean)=>void;selectMap?:(ref:TopicRef)=>void;
  reveal:(ref:TopicRef)=>void;
  revealLayout:(ref:TopicRef)=>void;
}>;

function topicDateControl(editor:EditorSession,live:LiveProperties,body:HTMLElement,{mapId,topicId}:TopicRef,actions:TopicActions){
  const schedule=mindGroup(body,"schedule",tr("日期"));
  const row=document.createElement("div"),field=document.createElement("div");
  row.className="topic-field-row";field.className="transform-fields appearance-fields";
  row.append(field);schedule.append(row);
  const input=propertyWidget(field,{kind:"input",type:"date",name:"topicDate",caption:tr("主题日期"),label:tr("主题日期"),
    min:MIN_CALENDAR_DATE,max:MAX_CALENDAR_DATE}).querySelector("input")!;
  const end=propertyWidget(field,{kind:"input",type:"date",name:"topicEndDate",caption:tr("结束日期"),label:tr("结束日期"),
    min:MIN_CALENDAR_DATE,max:MAX_CALENDAR_DATE}).querySelector("input")!;
  const get=(doc:BoardDocument)=>doc.objects[mapId] as MindMap;
  function write(control:HTMLElement,value:string|undefined,finish?:string){
    if(!live.write(control,value?tr("设置主题日期"):tr("清除主题日期"),d=>withTopicDate(get(d),topicId,value,finish),false))return;
    actions.reveal({mapId,topicId});
    // Clearing disables its button and may hide the entire row. Keep the next
    // keyboard undo attached to the same topic, even outside a timeline.
    if(!value)queueMicrotask(()=>{
      const active=document.activeElement;
      if(!live.current()||active!==document.body&&active!==clear&&active!==input&&active!==end)return;
      if(input.getClientRects().length)input.focus({preventScroll:true});
      else actions.focus({mapId,topicId});
    });
  }
  const clear=propertyWidget(row,{kind:"action",label:tr("清除日期"),className:"topic-field-reset",
    run:()=>write(input,undefined)}) as HTMLButtonElement;
  live.watch(()=>{
    const map=get(editor.doc),{date,endDate}=map.topics[topicId];
    if(input.value!==(date??""))input.value=date??"";
    if(end.value!==(endDate??""))end.value=endDate??"";
    input.max=endDate??MAX_CALENDAR_DATE;
    end.disabled=!date;end.min=date??MIN_CALENDAR_DATE;
    clear.disabled=date===undefined;
    const parent=parentIndex(map).get(topicId);
    row.hidden=date===undefined&&topicStructureView(map,topicId).layout!=="timeline"&&
      (!parent||topicStructureView(map,parent).layout!=="timeline");
    schedule.closest<HTMLElement>(".mi-group")!.hidden=row.hidden;
  });
  for(const control of [input,end])control.addEventListener("change",()=>{
    if(control.validity.valid)write(control,input.value||undefined,input.value&&end.value?end.value:undefined);
    else control.reportValidity();
  });
}

function branchStructureControls(editor:EditorSession,live:LiveProperties,body:HTMLElement,{mapId,topicId}:TopicRef,reveal:(ref:TopicRef)=>void,desktop=false){
  const get=(doc:BoardDocument)=>doc.objects[mapId] as MindMap;
  const map=get(editor.doc),parent=parentIndex(map).get(topicId);
  const parentLayout=parent?topicStructureView(map,parent).layout:map.layout;
  const inherited=mindLayoutLabels[parentLayout];
  const section=layoutGallery(body,live,()=>topicStructureView(get(editor.doc),topicId),value=>{
    const map=get(editor.doc),next=withBranchLayout(map,topicId,value||undefined);
    if(next&&next!==map&&editor.commitEdit({label:"修改子分支结构",patches:[{op:"putObject",value:next}]},editor.generation))reveal({mapId,topicId});
  },desktop,{id:topicId,inherited});
  section.classList.add("branch-structure-options");
  structureOptionControls(editor,live,section,d=>{
    const map=get(d),topic=map.topics[topicId];
    return topic.branchStructure?branchStructureView(map,topic):undefined;
  },(d,key,value)=>withBranchOption(get(d),topicId,key,value),()=>reveal({mapId,topicId}),"branch-");
  return section;
}

function mapActionControls(editor:EditorSession,map:MindMap,live:LiveProperties,body:HTMLElement,actions:TopicActions){
  const root=map.topics[map.rootId],target={mapId:map.id,topicId:map.rootId};
  const total=Object.keys(map.topics).length,done=completedTopicIds(map).size;
  const group=mindGroup(body,"actions",tr("脑图操作"),{fold:"actions",count:done?tr("已完成 ")+done+" / "+total:undefined});
  const shortcuts=document.createElement("div");
  shortcuts.className=root.childIds.length?"mind-shortcuts mi-trio":"mind-shortcuts mi-pair";group.append(shortcuts);
  function action(parent:HTMLElement,glyph:string,label:string,run:()=>void,title=label){
    return propertyWidget(parent,{kind:"action",className:"mind-command",glyph,label,title,run:()=>{if(live.current())run();}});
  }
  action(shortcuts,"locate",tr("中心主题"),()=>actions.focus(target),tr("选择中心主题"));
  if(root.childIds.length){
    action(shortcuts,root.collapsed?"plus":"fold",root.collapsed?tr("展开"):tr("折叠"),
      ()=>{if(foldTopic(editor,target))actions.reveal(target);},root.collapsed?tr("展开脑图"):tr("折叠脑图")).id="fold";
  }
  const completion=topicCompletionAction(map,root);
  action(shortcuts,completion.complete?"check":"reset",completion.complete?tr("全部完成"):tr("全部重开"),
    ()=>actions.complete(target,completion.complete),optionLabel(completion.label)).dataset.topicAction="completion";
  const transfer=mindGroup(body,"transfer",tr("导入与导出"),{fold:"transfer"});
  transfer.classList.add("mind-transfer");
  action(transfer,"paste",tr("粘贴导入"),()=>actions.pasteOutline(target));
  action(transfer,"copy",tr("复制为 Markdown"),()=>actions.copyMarkdown(target));
  action(transfer,"document",tr("转换为 Markdown 文档"),()=>actions.toMarkdown(map.id));
}

export function mindProperties(editor:EditorSession,map:MindMap,ref:TopicRef|undefined,row:LocalTopic|undefined,workspace:WorkspaceTheme,enabled:()=>boolean,actions:TopicActions){
  const form=document.createElement("form");form.className="transform mind-style mind-inspector";
  const live=liveProperties(editor,form,enabled);
  const sections:ObjectSection[]=[];
  function section(key:string,title:string){
    const part=document.createElement("section"),body=document.createElement("div");
    part.className="property-section";part.dataset.topicGroup=key;part.setAttribute("aria-label",title);
    body.className="topic-section-body";part.append(body);form.append(part);
    sections.push({key,label:title,parts:[part]});return body;
  }
  function command(parent:HTMLElement,label:string,fn:()=>void,glyph?:string,disabled=false){
    return propertyWidget(parent,{kind:"action",label,glyph,disabled,run:()=>{if(live.current())fn();}});
  }
  const root=!ref||ref.topicId===map.rootId,desktop=actions.desktopScopes;
  const target=ref??{mapId:map.id,topicId:map.rootId},topic=map.topics[target.topicId];
  const parentId=parentIndex(map).get(topic.id);
  const whole=(desktop?!ref:root)?mapStyleControls(editor,map,live,section,actions):undefined;
  const branch=desktop&&ref&&!root&&topic.childIds.length?branchSelection(map,new Set([topic.id])):undefined;
  const appearance=ref?section("appearance",desktop?tr("本主题"):root?tr("根节点外观"):tr("节点外观")):undefined;
  function structureGroup(){
    // A center is a topic. Only an explicit map selection owns the global layout.
    return !desktop?section("structure",root?tr("脑图操作"):tr("分支操作")):
      branch?section("structure",tr("整个分支")):appearance??whole!.themeBody;
  }
  const structure=structureGroup();
  const local=desktop&&appearance?appearance:structure;
  if(!desktop||ref)topicDateControl(editor,live,local,target,actions);
  const branchFields=!root&&(!desktop||branch||topic.branchStructure)?
    branchStructureControls(editor,live,structure,target,actions.revealLayout,desktop):undefined;
  function addAppearance(){
    if(ref&&appearance){
      if(!actions.editing&&!actions.outlineMode&&actions.picture&&(!desktop||topic.image)){
        const picture=desktop?mindGroup(appearance,"picture",tr("图片设置"),{fold:"picture",open:!!topic.image?.only}):appearance;
        actions.picture(picture,ref);
      }
      if(!desktop||!topic.image?.only){
        if(desktop)mindFontSlot(appearance,"appearance");
        return topicAppearanceControls(editor,new Map([[map.id,[ref.topicId]]]),live,appearance,{ref,row,theme:()=>workspace},desktop);
      }
    }
  }
  const topicReset=addAppearance();

  function addLevels(){
    // Parent-side controls belong to the owning balanced map, not to the
    // independent layout this topic may use for its own descendants.
    const canChooseSide=parentId&&(parentId===map.rootId||map.topics[parentId].branchStructure)&&topicStructureView(map,parentId).layout==="balanced";
    if((whole||!root)&&(topic.childIds.length||canChooseSide)){
      const levels=!canChooseSide&&branchFields?branchFields:
        mindGroup(whole?.layout??structure,"levels",canChooseSide?tr("层级与位置"):tr("显示层级"));
      if(canChooseSide){
        const get=(d:BoardDocument)=>d.objects[map.id] as MindMap;
        const group=propertyWidget(levels,{kind:"radio",name:"topicSide",caption:tr("主分支位置"),
          values:[["left",tr("左侧")],["auto",tr("自动")],["right",tr("右侧")]],initial:topic.side??"auto",
          change:input=>{if(input.checked&&live.write(input,tr("修改主分支位置"),d=>withTopicSide(get(d),topic.id,
            input.value==="left"||input.value==="right"?input.value:undefined),false))actions.reveal(target);}});
        live.watch(()=>{
          const current=get(editor.doc);
          for(const input of group.querySelectorAll("input"))input.checked=input.value===(current.topics[topic.id].side??"auto");
        });
      }
      levelControls(editor,map,live,levels,target,actions.revealLayout);
    }
  }
  addLevels();
  if(desktop&&!ref){
    mapActionControls(editor,map,live,structure,actions);
    return {...live,sections,syncTheme:()=>live.sync()};
  }
  let branchReset:ReturnType<typeof topicAppearanceControls>;
  if(branch){
    mindFontSlot(structure,"structure");
    branchReset=topicAppearanceControls(editor,new Map([[map.id,[...branch.all]]]),live,structure,undefined,desktop,true);
  }

  function addShortcuts(){
    const shortcuts=mindGroup(local,"actions",tr("快捷操作"),desktop?{fold:"actions"}:undefined);
    if(!ref)command(shortcuts,tr("编辑脑图"),()=>actions.focus(target),"edit");
    else if(!desktop)command(shortcuts,tr("编辑节点文字"),()=>actions.rename(target),"edit");
    const add=root?shortcuts:mindPair(shortcuts);
    command(add,tr("新增子主题"),()=>actions.add(target,"child"),"child");
    if(!root)command(add,tr("新增同级主题"),()=>actions.add(target,"sibling"),"sibling");
    if(desktop&&ref&&actions.note&&!actions.editing)
      command(shortcuts,topic.note?tr("编辑备注"):tr("添加备注"),()=>actions.note?.(ref),"note");
    const branchActions=branch?mindGroup(structure,"actions",tr("快捷操作"),{fold:"actions"}):shortcuts;
    topicReset?.(shortcuts);
    branchReset?.(branchActions);
    return {shortcuts,branchActions};
  }
  const {shortcuts,branchActions}=addShortcuts();
  function addBranchActions(){
    if(!desktop||!root){
      const canFold=topic.childIds.length>0;
      const state=canFold?mindPair(branchActions):branchActions;
      if(canFold){
        const label=root?topic.collapsed?tr("展开脑图"):tr("折叠脑图"):topic.collapsed?tr("展开分支"):tr("折叠分支");
        const fold=command(state,label,()=>{if(foldTopic(editor,target))actions.reveal(target);},topic.collapsed?"plus":"fold");
        if(root)fold.id="fold";
      }
      const completion=topicCompletionAction(map,topic);
      command(state,optionLabel(completion.label),()=>actions.complete(target,completion.complete),completion.complete?"check":"reset").dataset.topicAction="completion";
    }
    if(!root&&parentId)command(shortcuts,tr("返回上级主题"),()=>{
      const parent={mapId:map.id,topicId:parentId};actions.focus(parent);actions.reveal(parent);
    },"locate",actions.outlineMode==="multiple");
    if(!desktop&&ref&&actions.selectMap)
      command(shortcuts,tr("选择整张脑图"),()=>actions.selectMap?.(ref),"topic-center").dataset.topicAction="select-map";
  }
  addBranchActions();
  function addOrdering(){
    if(!root&&(!desktop||!actions.outlineMode)){
      const peers=canvasSiblings(map,topic.id),index=peers.indexOf(topic.id);
      const across=canvasOrder(map,topic.id).axis==="x";
      const move=(delta:-1|1)=>{if(reorderTopic(editor,target,delta))actions.reveal(target);};
      const level=(indent:boolean)=>{if(changeTopicLevel(editor,target,indent))actions.reveal(target);};
      const orderable=index>=0&&peers.length>1,up=levelDrop(map,topic.id,false),down=levelDrop(map,topic.id,true);
      if(orderable||up||down){
        const positions=mindGroup(structure,"move",tr("排序与层级"),{fold:"move",count:orderable?(index+1)+" / "+peers.length:undefined});
        if(orderable){
          const order=mindPair(positions);
          command(order,across?tr("左移"):tr("上移"),()=>move(-1),undefined,!!actions.outlineMode||index===0);
          command(order,across?tr("右移"):tr("下移"),()=>move(1),undefined,!!actions.outlineMode||index>=peers.length-1);
        }
        if(up||down){
          const hierarchy=mindPair(positions);
          command(hierarchy,tr("提升一级"),()=>level(false),undefined,!!actions.outlineMode||!up);
          command(hierarchy,tr("降级为子主题"),()=>level(true),undefined,!!actions.outlineMode||!down);
        }
      }
    }
  }
  addOrdering();
  function addTransferAndDelete(){
    if(!desktop||!root){
      const transfer=mindGroup(structure,"transfer",tr("导入与导出"),{fold:"transfer"});
      command(transfer,tr("粘贴导入"),()=>actions.pasteOutline(target),"paste");
      command(transfer,tr("复制为 Markdown"),()=>actions.copyMarkdown(target),"copy");
      if(root)command(transfer,tr("转换为 Markdown 文档"),()=>actions.toMarkdown(map.id),"document");
    }
    if(!root){
      const danger=desktop?branchActions:mindGroup(structure,"danger","");
      const label=branch?tr("删除整个分支")+" ("+branch.all.size+")":topic.childIds.length?tr("删除此分支"):tr("删除主题");
      command(danger,label,()=>actions.remove(target),"delete",actions.outlineMode==="multiple").dataset.topicAction="delete";
    }
  }
  addTransferAndDelete();
  return {...live,sections,syncTheme(theme:WorkspaceTheme){workspace=theme;live.sync();}};
}

export function topicAppearanceControls(editor:EditorSession,targets:ReadonlyMap<Id,readonly Id[]>,live:LiveProperties,section:HTMLElement,
  single?:{ref:TopicRef;row?:LocalTopic;theme:()=>WorkspaceTheme},desktop=false,branch=false){
  const fieldName=(name:string)=>branch?"branch-"+name:name;
  const fills=new Map<Id,readonly Id[]>();
  let hasFrame=false;
  for(const [mapId,ids] of targets){
    const map=editor.doc.objects[mapId] as MindMap,parents=parentIndex(map);
    const editable=ids.filter(id=>{
      const parent=parents.get(id),grandparent=parent&&parents.get(parent);
      const scope=topicStructureView(map,id);
      const row=single?.ref.topicId===id?single.row:undefined;
      const framed=row?!topicUnderlined(row.scopeLayout??map.layout,row.depth):
        id===scope.rootId||parent===scope.rootId||!grandparent||grandparent===scope.rootId||!topicUnderlined(scope.layout,3);
      hasFrame||=framed;
      return framed||map.topics[id].appearance?.fill!==undefined;
    });
    if(editable.length)fills.set(mapId,editable);
  }
  const effective=single&&((d:BoardDocument)=>{
    const map=d.objects[single.ref.mapId] as MindMap;
    return topicPaint(map,map.topics[single.ref.topicId],single.row??"right",single.theme());
  });
  const sample=desktop&&section.querySelector<HTMLElement>(".mi-font");
  if(sample&&effective&&single)live.watch(()=>{
    const paint=effective(editor.doc);
    sample.style.setProperty("--mi-fill",paint.fill);
    sample.style.setProperty("--mi-ink",paint.textColor);
    sample.style.setProperty("--mi-stroke",paint.stroke);
    sample.dataset.skin=(editor.doc.objects[single.ref.mapId] as MindMap).skin??"rounded";
    sample.toggleAttribute("data-underline",paint.underline);
  });
  function appearance(d:BoardDocument,key?:keyof TopicAppearance,value?:string|number){
    const changed=new Map<Id,MindMap>();
    for(const [mapId,ids] of key==="fill"?fills:targets){
      const map=d.objects[mapId] as MindMap;
      const next=withTopicAppearances(map,ids,old=>{
        if(!key)return;
        const style={...old,[key]:value};if(value===undefined)delete style[key];
        return style;
      });
      if(!next)return;
      if(next!==map)changed.set(mapId,next);
    }
    return changed;
  }
  function fieldValue(d:BoardDocument,key:keyof TopicAppearance){
    let value:TopicAppearance[typeof key]=undefined,first=true,overridden=false,mixed=false;
    for(const [mapId,ids] of key==="fill"?fills:targets){
      const map=d.objects[mapId] as MindMap;
      for(const id of ids){
        const raw=map.topics[id].appearance?.[key];
        const next=typeof raw==="string"?raw.toLowerCase():raw;
        overridden||=next!==undefined;
        if(first){value=next;first=false;}else mixed||=value!==next;
      }
    }
    return {value:mixed?undefined:value,overridden,mixed};
  }
  const body=mindGroup(section,"appearance",branch?tr("分支外观"):tr("文字与外观"),
    branch?{fold:"branch-look",count:tr("含折叠主题")}:undefined);
  const grid=document.createElement("div");
  grid.className="topic-appearance mind-options";body.append(grid);
  function bindReset(row:HTMLElement,key:keyof TopicAppearance,title:string){
    const reset=row.querySelector<HTMLButtonElement>(".mind-reset")!;
    reset.title=title;reset.setAttribute("aria-label",title);
    reset.addEventListener("click",()=>live.write(reset,title,d=>appearance(d,key),false));
    live.watch(()=>{reset.disabled=!fieldValue(editor.doc,key).overridden;});
  }
  const underline=!hasFrame;
  const paints=desktop?document.createElement("div"):grid;
  const presets=desktop?document.createElement("div"):undefined;
  function paint(key:"fill"|"stroke"|"textColor",name:string,title:string,resetTitle:string){
    const row=document.createElement("div");
    row.className="topic-paint";paints.append(row);
    row.toggleAttribute("data-batch",!single);
    const read=()=>fieldValue(editor.doc,key).value as string|undefined;
    const placeholder=key==="textColor"?tr("自动"):tr("继承");
    const color=propertyColor(row,fieldName(name),title,read(),{placeholder,effective:effective?.(editor.doc)[key],
      onInput:(value,source)=>{
        if(source===color.picker)live.write(source,"修改"+title,d=>value===undefined?new Map():appearance(d,key,value));
      }});
    // The picker previews a continuous gesture. Typing a hex code is a draft.
    for(const event of ["blur","change"])color.picker.addEventListener(event,()=>live.finish(color.picker));
    const sync=()=>color.sync(read(),effective?.(editor.doc)[key]);
    mindDraftField(live,color.input,()=>{
      const value=color.input.value.trim().toLowerCase();
      if(value&&!isHexPaint(value)||value===(read()??""))return;
      live.write(color.input,"修改"+title,d=>appearance(d,key,value||undefined),false);
    },sync);
    live.watch(skip=>{
      if(skip!==color.picker)sync();
      const mixed=fieldValue(editor.doc,key).mixed;
      color.input.placeholder=mixed?tr("不同值"):placeholder;
      row.toggleAttribute("data-mixed",mixed);
    });
    propertyWidget(row,{kind:"action",className:"mind-reset",label:"",glyph:"reset",title:resetTitle});
    bindReset(row,key,resetTitle);
    if(presets&&key===(fills.size?"fill":"stroke")){
      const label=document.createElement("span");
      presets.className="mi-presets";label.textContent=(key==="fill"?tr("填充"):tr("描边"))+tr("预设");
      presets.append(label);grid.append(presets);
      liveSwatches(live,presets,key,title,key==="fill"?fillPresets.slice(1):strokePresets,read,(d,v)=>appearance(d,key,v));
    }
  }
  const ink=()=>paint("textColor","topicInk",tr("文字颜色"),tr("恢复自动字色"));
  if(!desktop)ink();
  function measure(key:"width"|"strokeWidth",name:string,caption:string,min:number,max:number){
    const stroke=key==="strokeWidth";
    const row=mindMeasure(grid,live,{kind:"topic-measure",name:fieldName(name),caption,min,max,
      sample:stroke?"stroke":"width",presets:stroke?[1,2,3,4]:[80,112,144,176]},()=>{
      const {value,mixed}=fieldValue(editor.doc,key);
      return {value:typeof value==="number"?value:undefined,mixed};
    },(field,value)=>live.write(field,"修改"+caption,d=>appearance(d,key,value),false));
    bindReset(row,key,stroke?tr("恢复继承的")+caption:tr("恢复自动宽度"));
  }
  const align=propertyWidget(grid,{kind:"radio",name:fieldName("topicAlign"),caption:tr("文字对齐"),initial:"center",values:topicAlignmentChoices,
    change:input=>{if(input.checked)live.write(input,"修改节点文字对齐",d=>planTopicAlignment(d,targets,input.value),false);}});
  live.watch(()=>{
    const value=commonTopicAlignment(editor.doc,targets);
    align.toggleAttribute("data-mixed",value===undefined);
    for(const input of align.querySelectorAll("input"))input.checked=input.value===value;
  });
  measure("width","topicWidth",desktop?tr("换行宽度"):tr("节点宽度"),MIN_TOPIC_WIDTH,MAX_TOPIC_WIDTH);
  if(desktop){
    paints.className="mi-paints";grid.append(paints);
    ink();
  }
  if(fills.size)paint("fill","topicFill",tr("主题填充"),tr("恢复继承的")+tr("填充"));
  const lineColor=underline?tr("下划线颜色"):tr("描边颜色");
  paint("stroke","topicStroke",lineColor,tr("恢复继承的")+lineColor);
  measure("strokeWidth","topicStrokeWidth",underline?tr("下划线粗细"):tr("描边粗细"),0,MAX_TOPIC_STROKE);
  // Resetting every override is a scope action, separate from the individual paint controls.
  function resetControl(actions?:HTMLElement){
    const heading=actions?.previousElementSibling as HTMLElement|null;
    const label=tr("继承脑图样式");
    const inherit=propertyWidget(heading??grid,{kind:"action",className:"topic-inherit",glyph:"reset",label,title:label,
      run:()=>live.write(inherit,label,d=>appearance(d),false)}) as HTMLButtonElement;
    live.watch(()=>{inherit.disabled=![...targets].some(([mapId,ids])=>{
      const map=editor.doc.objects[mapId] as MindMap;return ids.some(id=>map.topics[id].appearance);
    });});
  }
  if(desktop&&(single||branch))return resetControl;
  resetControl();
}
