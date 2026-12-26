import {tr} from "./i18n.ts";
import {propertyWidget} from "./property-view.ts";
import {customFields,numberPresets,topicAlignmentChoices} from "./property-choices.ts";
import {commonTopicAlignment,planTopicAlignment} from "../features/mindmap.ts";
import {isDirectionalMindLayout,MAX_TOPIC_STROKE,MAX_TOPIC_WIDTH,MIN_TOPIC_WIDTH} from "../core/document.ts";
import {MAX_CALENDAR_DATE,MIN_CALENDAR_DATE} from "../core/calendar-date.ts";
import type {BoardDocument,Id,MindMap,TopicAppearance} from "../core/document.ts";
import {branchSelection} from "../features/mindmap-branches.ts";
import {withTopicInput,foldTopic,MIND_THEMES,parentIndex,reorderTopic,withBranchLayout,withBranchOption,withFishboneDirection,withMindStructureOption,withMindStyle,withTopicAppearances,withTopicDate,withTopicSide} from "../features/mindmap.ts";
import type {TopicRef,TopicRelation} from "../features/mindmap.ts";
import {topicCompletionAction} from "../features/mindmap-completion.ts";
import {mindGapLimited,topicStructureView,topicUnderlined} from "../features/mindmap-layout.ts";
import {MIND_PRESETS,mindDensity,mindSpacing,withMindDensity,withMindSpacing} from "../features/mindmap-density.ts";
import {branchStructureView} from "../features/mindmap-mixed.ts";
import type {LocalTopic} from "../features/mindmap-layout.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";
import {topicPaint} from "../scene/board.ts";
import {planMapOrigin} from "../session/transform.ts";
import type {EditorSession} from "../session/editor.ts";
import {draftNumber,integerFields,liveProperties,numericInput} from "./property-draft.ts";
import type {LiveProperties} from "./property-draft.ts";
import {fillPresets,liveColor,liveSwatches,strokePresets} from "./property-color.ts";
import type {ObjectSection} from "./text-format-bar.ts";
import {mindTableProperties} from "./mind-table-properties.ts";
import {mindLayoutLabels,structureOptionControls} from "./mind-structure-options.ts";

export function mindLayoutAdjustments(editor:EditorSession,map:MindMap,live:LiveProperties,layout:HTMLElement){
  const get=(d:BoardDocument)=>d.objects[map.id] as MindMap;
  const panel=document.createElement("div");panel.className="mind-adjustments";layout.append(panel);
  if(isDirectionalMindLayout(map.layout)){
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
    function commit(){
      if(!live.current())return;
      const n=numericInput(input,true);
      if(n!==undefined&&Number.isFinite(n)&&n>=min&&n<=max&&n!==read(editor.doc))
        live.write(input,"修改"+caption,d=>plan(get(d),n),false);
      input.value=String(read(editor.doc));
    }
    input.addEventListener("focus",()=>input.select());
    input.addEventListener("blur",commit);
    input.addEventListener("keydown",e=>{
      if(e.isComposing||e.keyCode===229||e.ctrlKey||e.metaKey||e.altKey)return;
      if(e.key==="Escape"||e.key==="Enter"){
        e.preventDefault();e.stopPropagation();
        if(e.key==="Escape")input.value=String(read(editor.doc));
        input.blur();
      }
    });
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
  adjustment(false);
  adjustment(true);
}

function mapStyleControls(editor:EditorSession,map:MindMap,live:LiveProperties,section:(key:string,title:string)=>HTMLElement,desktop=false){
  const layout=section("layout",tr("整图布局")),theme=section("theme",desktop?tr("脑图配色"):tr("主题与配色"));
  const get=(d:BoardDocument)=>d.objects[map.id] as MindMap;
  function choice(key:"layout"|"skin"|"theme",name:string,caption:string,options:Record<string,string>){
    const group=propertyWidget(key==="layout"?layout:theme,{kind:"mind-choice",setting:key,name,caption,values:options});
    for(const input of group.querySelectorAll("input")){
      const value=input.value;
      live.watch(()=>{const m=get(editor.doc);input.checked=value===(key==="layout"?m.layout:key==="skin"?m.skin??"rounded":MIND_THEMES.find(t=>t===m.theme)??"indigo");});
      input.addEventListener("change",()=>{
        if(!input.checked||!live.current())return;
        const m=get(editor.doc);
        if(key==="layout"){
          // A new layout can replace frames with underlines or change the selected topic's table.
          // Rebuild those controls through the normal selection refresh, preserving the active page.
          const next=withMindStyle(m,value as MindMap["layout"],m.theme);
          if(next&&next.layout!==m.layout)editor.commitEdit({label:"修改"+caption,patches:[{op:"putObject",value:next}]},editor.generation);
          return;
        }
        live.write(input,"修改"+caption,()=>withMindStyle(m,m.layout,key==="theme"?value:m.theme,
          key==="skin"?{skin:value as MindMap["skin"]}:undefined),false);
      });
    }
  }
  choice("layout","mindLayout",tr("排列方式"),mindLayoutLabels);
  structureOptionControls(editor,live,layout,get,(d,key,value)=>key==="fishboneDirection"?withFishboneDirection(get(d),value??"left"):
    withMindStructureOption(get(d),key,value));
  mindLayoutAdjustments(editor,map,live,layout);
  choice("skin","mindSkin",desktop?tr("主题形状"):tr("主题皮肤"),{rounded:tr("圆角"),square:tr("方角"),capsule:tr("胶囊")});
  choice("theme","mindPalette",tr("分支色板"),{spectrum:tr("缤纷"),indigo:tr("靛蓝"),mint:tr("薄荷"),warm:tr("暖橙")});
  if(desktop)return layout;
  const origin=document.createElement("fieldset"),legend=document.createElement("legend"),position=document.createElement("div");
  origin.className="mind-choice";legend.textContent=tr("整图原点");position.className="transform-fields";
  for(const key of ["x","y"] as const)live.number(position,key,key.toUpperCase(),d=>get(d).origin[key],(d,n)=>{
    const m=get(d),at={...m.origin,[key]:n};return planMapOrigin(m,at.x,at.y);
  },undefined,undefined,true);
  origin.append(legend,position);layout.append(origin);
  return layout;
}

type TopicActions=Readonly<{
  desktopScopes?:boolean;
  note?:(ref:TopicRef)=>void;
  hasTopicActions?:boolean;
  editing?:boolean;
  outlineMode?:"multiple"|"fixed";
  focus:(ref:TopicRef)=>void;rename:(ref:TopicRef)=>void;remove:(ref:TopicRef)=>void;pasteOutline:(ref:TopicRef)=>void;
  add:(ref:TopicRef,relation:TopicRelation)=>void;
  copyMarkdown:(ref:TopicRef)=>void;toMarkdown:(id:Id)=>void;
  complete:(ref:TopicRef,complete:boolean)=>void;selectMap?:(ref:TopicRef)=>void;
  reveal:(ref:TopicRef)=>void;
}>;

function topicDateControl(editor:EditorSession,live:LiveProperties,body:HTMLElement,{mapId,topicId}:TopicRef,reveal:TopicActions["reveal"]){
  const row=document.createElement("div"),field=document.createElement("div");
  row.className="topic-field-row";field.className="transform-fields appearance-fields";
  row.append(field);body.append(row);
  const input=propertyWidget(field,{kind:"input",type:"date",name:"topicDate",caption:tr("主题日期"),label:tr("主题日期"),
    min:MIN_CALENDAR_DATE,max:MAX_CALENDAR_DATE}).querySelector("input")!;
  const end=propertyWidget(field,{kind:"input",type:"date",name:"topicEndDate",caption:tr("结束日期"),label:tr("结束日期"),
    min:MIN_CALENDAR_DATE,max:MAX_CALENDAR_DATE}).querySelector("input")!;
  const get=(doc:BoardDocument)=>doc.objects[mapId] as MindMap;
  function write(control:HTMLElement,value:string|undefined,finish?:string){
    if(live.write(control,value?tr("设置主题日期"):tr("清除主题日期"),d=>withTopicDate(get(d),topicId,value,finish),false))reveal({mapId,topicId});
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
    row.hidden=topicStructureView(map,topicId).layout!=="timeline"&&map.layout!=="timeline"&&date===undefined;
  });
  for(const control of [input,end])control.addEventListener("change",()=>{
    if(control.validity.valid)write(control,input.value||undefined,input.value&&end.value?end.value:undefined);
    else control.reportValidity();
  });
}

function branchStructureControls(editor:EditorSession,live:LiveProperties,body:HTMLElement,{mapId,topicId}:TopicRef){
  const section=document.createElement("div"),field=document.createElement("div");
  section.className="branch-structure-options";field.className="transform-fields appearance-fields";
  section.append(field);body.append(section);
  const get=(doc:BoardDocument)=>doc.objects[mapId] as MindMap;
  const layouts=Object.entries(mindLayoutLabels).map(([value,label])=>[value,value==="left"||value==="right"||value==="balanced"?tr("思维导图 · ")+label:label] as const);
  const input=propertyWidget(field,{kind:"select",name:"branchStructure",caption:tr("子分支结构"),values:[["",tr("继承上层")],...layouts]}).querySelector("select")!;
  live.watch(()=>{input.value=get(editor.doc).topics[topicId].branchStructure?.layout??"";});
  input.addEventListener("change",()=>{
    if(!live.current())return;
    const map=get(editor.doc),next=withBranchLayout(map,topicId,input.value||undefined);
    if(next&&next!==map)editor.commitEdit({label:"修改子分支结构",patches:[{op:"putObject",value:next}]},editor.generation);
  });
  structureOptionControls(editor,live,section,d=>{
    const map=get(d),topic=map.topics[topicId];
    return topic.branchStructure?branchStructureView(map,topic):undefined;
  },(d,key,value)=>withBranchOption(get(d),topicId,key,value),"branch-");
}

export function mindProperties(editor:EditorSession,map:MindMap,ref:TopicRef|undefined,row:LocalTopic|undefined,workspace:WorkspaceTheme,enabled:()=>boolean,actions:TopicActions){
  const form=document.createElement("form");form.className="transform mind-style";
  const live=liveProperties(editor,form,enabled);
  const sections:ObjectSection[]=[];
  function section(key:string,title:string){
    const part=document.createElement("section"),body=document.createElement("div");
    part.className="property-section";part.dataset.topicGroup=key;part.setAttribute("aria-label",title);
    body.className="topic-section-body";part.append(body);form.append(part);
    sections.push({key,label:title,parts:[part]});return body;
  }
  const root=!ref||ref.topicId===map.rootId,desktop=actions.desktopScopes;
  const target=ref??{mapId:map.id,topicId:map.rootId},topic=map.topics[target.topicId];
  const layout=(desktop?!ref:root)?mapStyleControls(editor,map,live,section,desktop):undefined;
  const branch=desktop&&ref&&!root&&topic.childIds.length?branchSelection(map,new Set([topic.id])):undefined;
  let appearance:HTMLElement|undefined;
  if(ref){
    appearance=section("appearance",desktop?tr("本主题"):root?tr("根节点外观"):tr("节点外观"));
    if(desktop&&!actions.editing){
      const field=propertyWidget(appearance,{kind:"textarea",name:"topicText",caption:tr("主题文字")}).querySelector("textarea")!;
      field.rows=2;
      live.input(field,tr("编辑主题文字"),d=>(d.objects[map.id] as MindMap).topics[topic.id].text,
        d=>withTopicInput(d.objects[map.id] as MindMap,topic.id,field.value,false));
    }
    topicAppearanceControls(editor,new Map([[map.id,[ref.topicId]]]),live,appearance,{ref,row,theme:()=>workspace},desktop);
  }
  const structure=section("structure",root?tr("脑图操作"):tr("分支操作"));
  if(desktop){
    if(!branch){
      const actionsSection=sections.pop()!;
      sections.find(s=>s.key===(ref?"appearance":"layout"))!.parts.push(...actionsSection.parts);
    }else{
      const hint=document.createElement("p");hint.className="property-hint";
      hint.textContent=tr("包含本主题和所有下级，包括已折叠的主题。");
      structure.append(hint);
      sections[sections.length-1].label=tr("整个分支")+" ("+branch.all.size+")";
    }
  }
  const local=desktop&&appearance?appearance:structure;
  if(ref||!desktop)topicDateControl(editor,live,local,target,actions.reveal);
  if(!root&&(!desktop||branch))branchStructureControls(editor,live,structure,target);
  if(!desktop||!ref||!root)mindTableProperties(editor,map,target,live,layout??structure,local);
  if(map.topics[map.rootId].childIds.includes(topic.id)){
    const get=(d:BoardDocument)=>d.objects[map.id] as MindMap;
    const group=propertyWidget(structure,{kind:"radio",name:"topicSide",caption:tr("主分支位置"),
      values:[["auto",tr("自动")],["left",tr("左侧")],["right",tr("右侧")]],initial:topic.side??"auto",
      change:input=>{if(input.checked&&live.write(input,"修改主分支位置",d=>withTopicSide(get(d),topic.id,
        input.value==="left"||input.value==="right"?input.value:undefined),false))actions.reveal(target);}});
    live.watch(()=>{
      const current=get(editor.doc);group.hidden=current.layout!=="balanced";
      for(const input of group.querySelectorAll("input"))input.checked=input.value===(current.topics[topic.id].side??"auto");
    });
  }
  if(root&&(!desktop||!ref)){
    const count=document.createElement("span");count.className="topic-count";
    count.textContent=Object.keys(map.topics).length+tr(" 个主题");structure.append(count);
  }
  function command(label:string,fn:()=>void,disabled=false){
    return propertyWidget(structure,{kind:"action",label,disabled,run:()=>{if(live.current())fn();}});
  }
  if(desktop||!actions.hasTopicActions){
    if(!ref)command(desktop?tr("选择中心主题"):tr("编辑脑图"),()=>actions.focus(target));
    else if(!desktop)command(tr("编辑节点文字"),()=>actions.rename(target));
    if(!desktop||ref)command(tr("新增子主题"),()=>actions.add(target,"child"));
    if(!root)command(tr("新增同级主题"),()=>actions.add(target,"sibling"));
  }
  if(desktop&&ref&&actions.note){
    propertyWidget(local,{kind:"action",label:topic.note?tr("编辑备注"):tr("添加备注"),run:()=>{if(live.current())actions.note?.(ref);}});
  }
  if(!desktop||!ref||!root){
    const completion=topicCompletionAction(map,topic);
    command(completion.label,()=>actions.complete(target,completion.complete)).dataset.topicAction="completion";
    command(tr("粘贴导入"),()=>actions.pasteOutline(target));
    command(tr("复制为 Markdown"),()=>actions.copyMarkdown(target));
  }
  if(root&&(!desktop||!ref))command(tr("转换为 Markdown 文档"),()=>actions.toMarkdown(map.id));
  if(!desktop&&ref&&actions.selectMap)command(tr("选择整张脑图"),()=>actions.selectMap?.(ref)).dataset.topicAction="select-map";
  if(!actions.hasTopicActions||branch){
    const name=root?tr("脑图"):tr("分支");
    if(!desktop||!ref||branch){
      const fold=command((topic.collapsed?tr("展开"):tr("折叠"))+name,()=>foldTopic(editor,target),!topic.childIds.length);
      if(root)fold.id="fold";
    }
  }
  if(!root){
    const parent=map.topics[parentIndex(map).get(topic.id)??""],index=parent?.childIds.indexOf(topic.id)??-1;
    command(tr("上移"),()=>reorderTopic(editor,target,-1),!!actions.outlineMode||index<=0);
    command(tr("下移"),()=>reorderTopic(editor,target,1),!!actions.outlineMode||!parent||index<0||index>=parent.childIds.length-1);
    command(branch?tr("删除整个分支")+" ("+branch.all.size+")":tr("删除此分支"),()=>actions.remove(target),actions.outlineMode==="multiple").dataset.topicAction="delete";
  }
  return {...live,sections,syncTheme(theme:WorkspaceTheme){workspace=theme;live.sync();}};
}

export function topicAppearanceControls(editor:EditorSession,targets:ReadonlyMap<Id,readonly Id[]>,live:LiveProperties,section:HTMLElement,
  single?:{ref:TopicRef;row?:LocalTopic;theme:()=>WorkspaceTheme},desktop=false){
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
  if(desktop){
    const key=fills.size?"fill":"stroke",caption=fills.size?tr("主题填充"):tr("下划线颜色");
    const title=document.createElement("h3");title.textContent=caption;section.append(title);
    liveSwatches(live,section,key,caption,fills.size?fillPresets.slice(1):strokePresets,
      ()=>fieldValue(editor.doc,key).value as string|undefined,(d,v)=>appearance(d,key,v));
    numberPresets(section,live,editor,tr("换行宽度"),[80,112,144,176],d=>fieldValue(d,"width").value as number|undefined,(d,v)=>appearance(d,"width",v));
  }
  const grid=desktop?customFields(section,"topic",tr("自定义主题外观")):document.createElement("div");
  if(!desktop){grid.className="transform-fields";section.append(grid);}
  function fieldRow(key:keyof TopicAppearance,title:string){
    const row=document.createElement("div"),control=document.createElement("div");
    row.className="topic-field-row";control.className="topic-field-control";
    row.append(control);grid.append(row);
    const reset=propertyWidget(row,{kind:"action",className:"topic-field-reset",label:"",glyph:"undo",title,
      run:()=>live.write(reset,title,d=>appearance(d,key,undefined),false)}) as HTMLButtonElement;
    live.watch(()=>{reset.disabled=!fieldValue(editor.doc,key).overridden;});
    return control;
  }
  const underline=!hasFrame;
  for(const [key,name,title] of [["fill","topicFill",tr("填充")],["textColor","topicInk",tr("文字")],["stroke","topicStroke",underline?tr("下划线颜色"):tr("描边颜色")]] as const){
    if(key==="fill"&&!fills.size)continue;
    const caption=key==="textColor"?tr("自动"):tr("继承");
    const field=fieldRow(key,key==="textColor"?tr("恢复自动字色"):tr("恢复继承的")+title);
    const color=liveColor(live,()=>editor.doc,field,name,title,d=>fieldValue(d,key).value as string|undefined,(d,v)=>appearance(d,key,v||undefined),
      {placeholder:caption},effective&&((d)=>effective(d)[key]));
    live.watch(()=>{color.input.placeholder=fieldValue(editor.doc,key).mixed?tr("不同值"):caption;});
  }
  for(const [key,name,title,min,max] of [["width","topicWidth",desktop?tr("换行宽度"):tr("节点宽度"),MIN_TOPIC_WIDTH,MAX_TOPIC_WIDTH],["strokeWidth","topicStrokeWidth",underline?tr("下划线粗细"):tr("描边粗细"),0,MAX_TOPIC_STROKE]] as const){
    const control=fieldRow(key,key==="width"?tr("恢复自动宽度"):tr("恢复继承的")+title);
    const read=(d:BoardDocument)=>fieldValue(d,key).value as number|undefined;
    const field=draftNumber(control,name,title,read(editor.doc),min,max);
    if(key==="width")integerFields(field);
    field.required=false;
    live.watch(()=>{field.placeholder=fieldValue(editor.doc,key).mixed?tr("不同值"):key==="width"?tr("自动"):tr("继承");});
    live.input(field,"修改"+title,read,d=>{
      const n=numericInput(field);if(n===undefined||!Number.isFinite(n)||n<min||n>max)return;
      return appearance(d,key,n);
    },d=>appearance(d,key,undefined));
  }
  const align=propertyWidget(section,{kind:"radio",name:"topicAlign",caption:tr("文字对齐"),initial:"center",values:topicAlignmentChoices,
    change:input=>{if(input.checked)live.write(input,"修改节点文字对齐",d=>planTopicAlignment(d,targets,input.value),false);}});
  live.watch(()=>{
    const value=commonTopicAlignment(editor.doc,targets);
    align.toggleAttribute("data-mixed",value===undefined);
    for(const input of align.querySelectorAll("input"))input.checked=input.value===value;
  });
  const inherit=propertyWidget(section,{kind:"action",className:"button topic-inherit",label:tr("继承脑图样式"),
    run:()=>live.write(inherit,tr("继承脑图样式"),d=>appearance(d),false)}) as HTMLButtonElement;
  live.watch(()=>{inherit.disabled=![...targets].some(([mapId,ids])=>{
    const map=editor.doc.objects[mapId] as MindMap;return ids.some(id=>map.topics[id].appearance);
  });});
}
