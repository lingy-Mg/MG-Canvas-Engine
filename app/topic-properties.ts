import {propertyWidget} from "./property-view.ts";
import {MAX_TOPIC_STROKE,MAX_TOPIC_WIDTH,MIN_TOPIC_WIDTH} from "../core/document.ts";
import {MAX_CALENDAR_DATE,MIN_CALENDAR_DATE} from "../core/calendar-date.ts";
import {MAX_MIND_GRID_COLUMNS,STRUCTURE_CHOICES} from "../core/mind-structure.ts";
import type {MindStructureOptions} from "../core/mind-structure.ts";
import type {BoardDocument,Id,MindMap,TopicAppearance} from "../core/document.ts";
import {foldTopic,MIND_THEMES,parentIndex,reorderTopic,withFishboneDirection,withMindStructureOption,withMindStyle,withTopicAppearances,withTopicDate,withTopicSide} from "../features/mindmap.ts";
import type {TopicRef,TopicRelation} from "../features/mindmap.ts";
import {topicCompletionAction} from "../features/mindmap-completion.ts";
import {DEFAULT_TOPIC_GAP,topicUnderlined} from "../features/mindmap-layout.ts";
import type {LocalTopic} from "../features/mindmap-layout.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";
import {topicPaint} from "../scene/board.ts";
import {planMapOrigin} from "../session/transform.ts";
import type {EditorSession} from "../session/editor.ts";
import {draftNumber,integerFields,liveProperties,numericInput} from "./property-draft.ts";
import type {LiveProperties} from "./property-draft.ts";
import {liveColor} from "./property-color.ts";
import type {ObjectSection} from "./text-format-bar.ts";
import {mindTableProperties} from "./mind-table-properties.ts";

function mapStyleControls(editor:EditorSession,map:MindMap,live:LiveProperties,section:(key:string,title:string)=>HTMLElement){
  const layout=section("layout","整图布局"),theme=section("theme","主题与配色");
  const grid=document.createElement("div");grid.className="mind-numbers";layout.append(grid);
  const get=(d:BoardDocument)=>d.objects[map.id] as MindMap;
  function number(key:"spacing"|"scale",name:string,title:string,min:number,max:number,increment:number){
    const row=propertyWidget(grid,{kind:"stepper",name,caption:title,min,max});
    const input=row.querySelector("input")!;
    const read=(d:BoardDocument)=>key==="spacing"?get(d).spacing??DEFAULT_TOPIC_GAP:Math.round((get(d).scale??1)*100);
    function plan(d:BoardDocument,v:number|undefined){
      if(v===undefined||!Number.isInteger(v)||v<min||v>max)return;
      const m=get(d);return v===read(d)?m:withMindStyle(m,m.layout,m.theme,{[key]:key==="spacing"?v:v/100});
    }
    live.input(input,"修改"+title,read,d=>plan(d,numericInput(input)));
    const buttons=row.querySelectorAll("button");
    for(const [i,sign] of [-1,1].entries()){
      const b=buttons[i];
      live.watch(()=>{const v=read(editor.doc);b.disabled=sign<0?v<=min:v>=max;});
      b.addEventListener("click",()=>live.write(b,"修改"+title,d=>plan(d,Math.max(min,Math.min(max,read(d)+sign*increment))),false));
    }
    if(key==="scale"){
      const slider=propertyWidget(grid,{kind:"input",type:"range",name:"mindScaleSlider",className:"mind-scale-slider",min,max,label:"整图大小滑块"}) as HTMLInputElement;
      live.input(slider,"修改整图大小",read,d=>plan(d,numericInput(slider)));
    }
  }
  number("spacing","mindSpacing","节点间距",4,80,1);number("scale","mindScale","整图大小（%）",50,200,5);
  function choice(key:"layout"|"skin"|"theme",name:string,caption:string,options:Record<string,string>){
    const group=propertyWidget(key==="layout"?layout:theme,{kind:"mind-choice",setting:key,name,caption,values:options});
    for(const input of group.querySelectorAll("input")){
      const value=input.value;
      live.watch(()=>{const m=get(editor.doc);input.checked=value===(key==="layout"?m.layout:key==="skin"?m.skin??"rounded":MIND_THEMES.find(t=>t===m.theme)??"indigo");});
      input.addEventListener("change",()=>{if(input.checked)live.write(input,"修改"+caption,d=>{
        const m=get(d);return withMindStyle(m,key==="layout"?value as MindMap["layout"]:m.layout,key==="theme"?value:m.theme,key==="skin"?{skin:value as MindMap["skin"]}:undefined);
      },false);});
    }
  }
  choice("layout","mindLayout","排列方式",{
    left:"向左",balanced:"双向",right:"向右",tree:"树形图",logic:"逻辑图",
    org:"组织结构图",bracket:"括号图","tree-table":"树型表格",grid:"网格",
    fishbone:"鱼骨图",timeline:"时间轴",matrix:"矩阵图",
  } satisfies Record<MindMap["layout"],string>);
  const direction=propertyWidget(layout,{kind:"radio",name:"fishboneDirection",caption:"分支方向",
    values:[["left","向左展开"],["right","向右展开"]],initial:map.fishboneDirection??"left",
    change:input=>{if(input.checked)live.write(input,"修改鱼骨图方向",d=>withFishboneDirection(get(d),input.value),false);}});
  live.watch(()=>{
    const m=get(editor.doc);
    direction.hidden=m.layout!=="fishbone";
    for(const field of direction.querySelectorAll("input"))field.checked=field.value===(m.fishboneDirection??"left");
  });
  function setting<K extends keyof typeof STRUCTURE_CHOICES>(kind:MindMap["layout"],key:K,caption:string,labels:readonly string[]){
    const values=STRUCTURE_CHOICES[key].map((value,i)=>[value,labels[i]] as const),fallback=values[0][0];
    const group=propertyWidget(layout,{kind:"radio",name:key,caption,values,initial:map.structureOptions?.[key]??fallback,
      change:input=>{if(input.checked)live.write(input,"修改"+caption,d=>withMindStructureOption(get(d),key,
        input.value===fallback?undefined:input.value as MindStructureOptions[K]),false);}});
    live.watch(()=>{
      const current=get(editor.doc);group.hidden=current.layout!==kind;
      const value=current.structureOptions?.[key]??fallback;
      for(const input of group.querySelectorAll("input"))input.checked=input.value===value;
    });
  }
  setting("tree","treeDirection","树干方向",["向右展开","向左展开"]);
  setting("logic","logicDirection","逻辑方向",["从左到右","从右到左"]);
  setting("bracket","bracketDirection","括号方向",["向右归组","向左归组"]);
  setting("org","orgDirection","层级方向",["自上而下","自下而上"]);
  setting("timeline","timelineFlow","轴向",["横向交替","横向单侧","纵向"]);
  setting("grid","gridAlignment","网格对齐",["居中","左对齐","右对齐"]);
  setting("matrix","matrixBorders","矩阵边框",["全部边框","表头与外框"]);
  const gridSection=document.createElement("div");gridSection.className="transform-fields appearance-fields";layout.append(gridSection);
  const columns=propertyWidget(gridSection,{kind:"select",name:"gridColumns",caption:"网格列数",values:[
    ["","自动"],...Array.from({length:MAX_MIND_GRID_COLUMNS},(_,i)=>[String(i+1),`${i+1} 列`] as const),
  ]}).querySelector("select")!;
  columns.addEventListener("change",()=>live.write(columns,"修改网格列数",d=>withMindStructureOption(get(d),"gridColumns",columns.value?Number(columns.value):undefined),false));
  live.watch(()=>{
    const current=get(editor.doc);gridSection.hidden=current.layout!=="grid";
    columns.value=String(current.structureOptions?.gridColumns??"");
  });
  layout.append(grid);
  choice("skin","mindSkin","主题皮肤",{rounded:"圆角",square:"方角",capsule:"胶囊"});
  choice("theme","mindPalette","分支色板",{spectrum:"缤纷",indigo:"靛蓝",mint:"薄荷",warm:"暖橙"});
  const origin=document.createElement("fieldset"),legend=document.createElement("legend"),position=document.createElement("div");
  origin.className="mind-choice";legend.textContent="整图原点";position.className="transform-fields";
  for(const key of ["x","y"] as const)live.number(position,key,key.toUpperCase(),d=>get(d).origin[key],(d,n)=>{
    const m=get(d),at={...m.origin,[key]:n};return planMapOrigin(m,at.x,at.y);
  },undefined,undefined,true);
  origin.append(legend,position);layout.append(origin);
  return layout;
}

type TopicActions=Readonly<{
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
  const input=propertyWidget(field,{kind:"input",type:"date",name:"topicDate",caption:"主题日期",label:"主题日期",
    min:MIN_CALENDAR_DATE,max:MAX_CALENDAR_DATE}).querySelector("input")!;
  const get=(doc:BoardDocument)=>doc.objects[mapId] as MindMap;
  function write(control:HTMLElement,value:string|undefined){
    if(live.write(control,value?"设置主题日期":"清除主题日期",d=>withTopicDate(get(d),topicId,value),false))reveal({mapId,topicId});
  }
  const clear=propertyWidget(row,{kind:"action",label:"清除日期",className:"topic-field-reset",
    run:()=>write(input,undefined)}) as HTMLButtonElement;
  live.watch(()=>{
    const map=get(editor.doc),date=map.topics[topicId].date;
    if(input.value!==(date??""))input.value=date??"";
    clear.disabled=date===undefined;
    row.hidden=map.layout!=="timeline"&&date===undefined;
  });
  input.addEventListener("change",()=>{if(input.validity.valid)write(input,input.value||undefined);});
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
  const root=!ref||ref.topicId===map.rootId;
  const layout=mapStyleControls(editor,map,live,section);
  if(ref){
    const appearance=section("appearance",root?"根节点外观":"节点外观");
    topicAppearanceControls(editor,new Map([[map.id,[ref.topicId]]]),live,appearance,{ref,row,theme:()=>workspace});
  }
  const structure=section("structure",root?"脑图操作":"分支操作");
  const target=ref??{mapId:map.id,topicId:map.rootId},topic=map.topics[target.topicId];
  topicDateControl(editor,live,structure,target,actions.reveal);
  mindTableProperties(editor,map,target,live,layout,structure);
  if(map.topics[map.rootId].childIds.includes(topic.id)){
    const get=(d:BoardDocument)=>d.objects[map.id] as MindMap;
    const group=propertyWidget(structure,{kind:"radio",name:"topicSide",caption:"主分支位置",
      values:[["auto","自动"],["left","左侧"],["right","右侧"]],initial:topic.side??"auto",
      change:input=>{if(input.checked&&live.write(input,"修改主分支位置",d=>withTopicSide(get(d),topic.id,
        input.value==="left"||input.value==="right"?input.value:undefined),false))actions.reveal(target);}});
    live.watch(()=>{
      const current=get(editor.doc);group.hidden=current.layout!=="balanced";
      for(const input of group.querySelectorAll("input"))input.checked=input.value===(current.topics[topic.id].side??"auto");
    });
  }
  if(root){
    const count=document.createElement("span");count.className="topic-count";
    count.textContent=Object.keys(map.topics).length+" 个主题";structure.append(count);
  }
  function command(label:string,fn:()=>void,disabled=false){
    return propertyWidget(structure,{kind:"action",label,disabled,run:()=>{if(live.current())fn();}});
  }
  if(!ref)command("编辑脑图",()=>actions.focus(target));
  else command("编辑节点文字",()=>actions.rename(target));
  command("新增子主题",()=>actions.add(target,"child"));
  if(!root)command("新增同级主题",()=>actions.add(target,"sibling"));
  const completion=topicCompletionAction(map,topic);
  command(completion.label,()=>actions.complete(target,completion.complete));
  command("粘贴导入",()=>actions.pasteOutline(target));
  command("复制为 Markdown",()=>actions.copyMarkdown(target));
  if(root)command("转换为 Markdown 文档",()=>actions.toMarkdown(map.id));
  if(ref&&actions.selectMap)command("选择整张脑图",()=>actions.selectMap?.(ref));
  const name=root?"脑图":"分支";
  const fold=command((topic.collapsed?"展开":"折叠")+name,()=>foldTopic(editor,target),!topic.childIds.length);
  if(root)fold.id="fold";
  if(!root){
    const parent=map.topics[parentIndex(map).get(topic.id)??""],index=parent?.childIds.indexOf(topic.id)??-1;
    command("上移",()=>reorderTopic(editor,target,-1),index<=0);
    command("下移",()=>reorderTopic(editor,target,1),!parent||index<0||index>=parent.childIds.length-1);
    command("删除此分支",()=>actions.remove(target));
  }
  return {...live,sections,syncTheme(theme:WorkspaceTheme){workspace=theme;live.sync();}};
}

export function topicAppearanceControls(editor:EditorSession,targets:ReadonlyMap<Id,readonly Id[]>,live:LiveProperties,section:HTMLElement,
  single?:{ref:TopicRef;row?:LocalTopic;theme:()=>WorkspaceTheme}){
  const fills=new Map<Id,readonly Id[]>();
  let hasFrame=false;
  for(const [mapId,ids] of targets){
    const map=editor.doc.objects[mapId] as MindMap,parents=parentIndex(map);
    const editable=ids.filter(id=>{
      const parent=parents.get(id),grandparent=parent&&parents.get(parent);
      const framed=!grandparent||grandparent===map.rootId||!topicUnderlined(map.layout,3);
      hasFrame||=framed;
      return framed||map.topics[id].appearance?.fill!==undefined;
    });
    if(editable.length)fills.set(mapId,editable);
  }
  const grid=document.createElement("div");grid.className="transform-fields";section.append(grid);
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
  function fieldRow(key:keyof TopicAppearance,title:string,caption:string){
    const row=document.createElement("div"),control=document.createElement("div");
    row.className="topic-field-row";control.className="topic-field-control";
    row.append(control);grid.append(row);
    const reset=propertyWidget(row,{kind:"action",className:"topic-field-reset",label:caption,title,
      run:()=>live.write(reset,title,d=>appearance(d,key,undefined),false)}) as HTMLButtonElement;
    live.watch(()=>{reset.disabled=!fieldValue(editor.doc,key).overridden;});
    return control;
  }
  const underline=!hasFrame;
  for(const [key,name,title] of [["fill","topicFill","填充"],["textColor","topicInk","文字"],["stroke","topicStroke",underline?"下划线颜色":"描边颜色"]] as const){
    if(key==="fill"&&!fills.size)continue;
    const caption=key==="textColor"?"自动":"继承";
    const field=fieldRow(key,key==="textColor"?"恢复自动字色":"恢复继承的"+title,caption);
    const color=liveColor(live,()=>editor.doc,field,name,title,d=>fieldValue(d,key).value as string|undefined,(d,v)=>appearance(d,key,v||undefined),
      {placeholder:caption},effective&&((d)=>effective(d)[key]));
    live.watch(()=>{color.input.placeholder=fieldValue(editor.doc,key).mixed?"不同值":caption;});
  }
  for(const [key,name,title,min,max] of [["width","topicWidth","节点宽度",MIN_TOPIC_WIDTH,MAX_TOPIC_WIDTH],["strokeWidth","topicStrokeWidth",underline?"下划线粗细":"描边粗细",0,MAX_TOPIC_STROKE]] as const){
    const control=fieldRow(key,key==="width"?"恢复自动宽度":"恢复继承的"+title,key==="width"?"自动":"继承");
    const read=(d:BoardDocument)=>fieldValue(d,key).value as number|undefined;
    const field=draftNumber(control,name,title,read(editor.doc),min,max);
    if(key==="width")integerFields(field);
    field.required=false;
    live.watch(()=>{field.placeholder=fieldValue(editor.doc,key).mixed?"不同值":key==="width"?"自动":"继承";});
    live.input(field,"修改"+title,read,d=>{
      const n=numericInput(field);if(n===undefined||!Number.isFinite(n)||n<min||n>max)return;
      return appearance(d,key,n);
    },d=>appearance(d,key,undefined));
  }
  const inherit=propertyWidget(section,{kind:"action",className:"button topic-inherit",label:"继承脑图样式",
    run:()=>live.write(inherit,"继承脑图样式",d=>appearance(d),false)}) as HTMLButtonElement;
  live.watch(()=>{inherit.disabled=![...targets].some(([mapId,ids])=>{
    const map=editor.doc.objects[mapId] as MindMap;return ids.some(id=>map.topics[id].appearance);
  });});
}
