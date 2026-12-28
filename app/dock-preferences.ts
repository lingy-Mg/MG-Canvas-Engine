import {classicOverride,type DockAppearance} from "./dock-style.ts";
import {localized,tr} from "./i18n.ts";
import {canBox,defaultToolbox,includeTodo,sameOrder,type Drop} from "./toolbox.ts";
// The rail and its preview share the same order. The settings list groups by purpose instead.
export const creationSections=localized(()=>([
  [
    {id:"shapes",label:tr("图形"),icon:"shapes",title:tr("图形"),controls:"shape-palette"},
    {id:"connect",label:tr("连接"),icon:"connect",title:tr("连接与箭头"),controls:"connect-tools"},
    {id:"mind",label:tr("脑图"),icon:"mind",title:tr("新建脑图")},
  ],[
    {id:"document",label:tr("文档"),icon:"document",title:tr("放置 Markdown 文档")},
    {id:"sticky",label:tr("便签"),icon:"sticky",title:tr("单击放置浅黄便签，拖动指定大小，选「无底色」写文字"),controls:"sticky-palette"},
    // Keep the saved layout key while the toolbox grows beyond tables.
    {id:"table",label:tr("工具箱"),icon:"toolbox",title:tr("打开工具箱"),controls:"table-options"},
    {id:"interactions",label:tr("组件"),icon:"interactions",title:tr("组件库"),controls:"component-shelf"},
    {id:"section",label:tr("区域框"),icon:"section",title:tr("绘制区域框")},
  ],[
    {id:"path",label:tr("路径"),icon:"path",title:tr("逐点绘制矢量路径")},
    {id:"ink",label:tr("手写"),icon:"ink-pen",title:tr("手写"),controls:"ink-tools"},
    {id:"image",label:tr("图片"),icon:"image",title:tr("导入 PNG、JPEG 或静态 WebP")},
  ],
] as const));
const creationTools=localized(()=>(creationSections.flat()));
export const toolboxTools=localized(()=>([
  {id:"grid",command:"place-table",label:tr("表格"),icon:"table",title:tr("整理数据")},
  {id:"gantt",command:"tool-gantt",label:tr("甘特图"),icon:"gantt",title:tr("项目任务")},
  {id:"calendar",command:"tool-calendar",label:tr("日历"),icon:"calendar",title:tr("记录日程")},
  {id:"todo",command:"tool-todo",label:tr("待办清单"),icon:"todo",title:tr("逐项勾选")},
  {id:"calculator",command:"tool-calculator",label:tr("计算卡片"),icon:"calculator",title:tr("逐行计算")},
  {id:"timer",command:"tool-timer",label:tr("计时器"),icon:"timer",title:tr("正计时与倒计时")},
  {id:"stickers",command:"tool-stickers",label:tr("贴画"),icon:"sticker",title:tr("表情与自定义贴画"),controls:"sticker-picker"},
  {id:"task-gantt",command:"place-task-gantt",label:tr("任务甘特图"),icon:"gantt",title:tr("插入甘特图 · 全板任务")},
  {id:"board-gantt",command:"board-gantt",label:tr("全板甘特图"),icon:"layers",title:tr("查看全板甘特图")},
] as const));
export const allCreationTools=localized(()=>[...creationTools,...toolboxTools]);
const creationById=new Map(allCreationTools.map((tool,index)=>[tool.id,index]));
export type CreationId=typeof allCreationTools[number]["id"];
export function commandOf(tool:typeof allCreationTools[number]){
  return "command" in tool?tool.command:"tool-"+tool.id;
}
export const dockTools=localized(()=>([
  ...creationTools,
  {id:"element-notes",label:tr("备注"),icon:"note"},
] as const));

const toolIds=dockTools.map(tool=>tool.id);
const options=["hand","history","labels","keys"] as const;
const dockKeys=[...toolIds,...options,...toolboxTools.map(t=>t.id),"select","multi","undo","redo"] as const;
export type DockTool=typeof dockTools[number]["id"];
export type DockKey=typeof dockKeys[number];
/** New tools start visible on existing installations. */
export type DockPreferences=readonly DockKey[];
/** Empty order keeps the original phone shortcuts. Explicit ordering also sets their priority. */
export type DockLayout=DockAppearance&{hidden:DockPreferences;order:readonly CreationId[];toolbox?:readonly string[]};
export type SavedDockLayout=DockLayout&{name:string};
export type DockSettings=DockLayout&{layouts:readonly SavedDockLayout[]};

export const dockGroups:readonly {label:string;tools:readonly DockTool[]}[]=localized(()=>([
  {label:tr("图示与结构"),tools:["shapes","connect","mind","section"]},
  {label:tr("文字与记录"),tools:["document","sticky","table","element-notes"]},
  {label:tr("绘制与素材"),tools:["path","ink","image","interactions"]},
]));
export const dockPresets:readonly {id:"all"|"notes"|"flow"|"draw";label:string;tools:readonly DockTool[]}[]=localized(()=>([
  {id:"all",label:tr("全部工具"),tools:toolIds},
  {id:"notes",label:tr("灵感速记"),tools:["document","sticky","table","ink","image","element-notes"]},
  {id:"flow",label:tr("流程脑图"),tools:["shapes","connect","mind","section","sticky","element-notes","image"]},
  {id:"draw",label:tr("自由绘图"),tools:["shapes","path","ink","image","sticky"]},
]));

export function setDockVisible(hidden:DockPreferences,keys:readonly DockKey[],visible:boolean):DockPreferences{
  return dockKeys.filter(key=>keys.includes(key)?!visible:hidden.includes(key));
}

export function applyDockPreset(hidden:DockPreferences,visible:readonly DockTool[]):DockPreferences{
  return [...toolIds.filter(id=>!visible.includes(id)),...options.filter(key=>hidden.includes(key))];
}

function parseOrder(value:unknown):CreationId[]{
  if(!Array.isArray(value))return [];
  const ids=new Set<CreationId>();
  for(const id of value)if(creationById.has(id))ids.add(id);
  if(!ids.size)return [];
  for(const {id} of creationTools)ids.add(id);
  return [...ids];
}

export function orderedTools(order:readonly CreationId[]){
  const ids=parseOrder(order);
  return ids.length?ids.map(id=>allCreationTools[creationById.get(id)!]):creationTools.slice();
}

export function dockBox(layout:DockLayout):readonly string[]{return layout.toolbox??defaultToolbox;}
export function primaryTools(layout:DockLayout){
  const box=dockBox(layout);
  return orderedTools(layout.order).filter(tool=>!box.includes(commandOf(tool)));
}
const phonePriority:readonly CreationId[]=["shapes","sticky","connect","mind"];
export function phoneTools(layout:DockLayout){
  const {hidden,order}=layout;
  return primaryTools({...layout,order:order.length?order:phonePriority}).filter(tool=>!hidden.includes(tool.id)).slice(0,phonePriority.length);
}

// Navigation and history have dedicated touch targets outside the creation strip.
// They can be stowed and brought back without changing the phone's shortcut count.
export const dockCommands=localized(()=>[
  {id:"tool-select",key:"select",label:tr("选择"),icon:"pointer"},
  {id:"tool-hand",key:"hand",label:tr("平移"),icon:"hand"},
  {id:"tool-multi",key:"multi",label:tr("多选"),icon:"select"},
  ...allCreationTools.map(tool=>({id:commandOf(tool),key:tool.id,label:tool.label,icon:tool.icon})),
  {id:"tool-element-notes",key:"element-notes",label:tr("备注"),icon:"note"},
  {id:"undo",key:"undo",label:tr("撤销"),icon:"undo"},
  {id:"redo",key:"redo",label:tr("重做"),icon:"redo"},
] as const);
const commandKeys=new Map<string,DockKey>(dockCommands.map(item=>[item.id,item.key]));
export function isDockHidden(layout:DockLayout,id:string){
  return layout.hidden.includes(commandKeys.get(id)!)||((id==="undo"||id==="redo")&&layout.hidden.includes("history"));
}
export function dockRows(layout:DockLayout){
  const box=dockBox(layout);
  const rail=["tool-select","tool-hand","tool-multi",...primaryTools(layout).map(commandOf),"tool-element-notes","undo","redo"];
  const all=[...rail.filter(id=>!box.includes(id)),...box];
  return {rail:rail.filter(id=>!box.includes(id)&&!isDockHidden(layout,id)),box:box.filter(id=>!isDockHidden(layout,id)),
    hidden:all.filter(id=>isDockHidden(layout,id))};
}
export function placeDockCommand(layout:DockLayout,id:string,{tray,before}:Drop):DockLayout{
  const key=commandKeys.get(id);
  if(!key||id===before||tray==="box"&&!canBox(id))return layout;
  if(tray==="hidden")return {...layout,hidden:setDockVisible(layout.hidden,[key],false)};
  let hidden=setDockVisible(layout.hidden,[key],true);
  if((key==="undo"||key==="redo")&&hidden.includes("history")){
    hidden=setDockVisible(setDockVisible(hidden,[key==="undo"?"redo":"undo"],false),["history"],true);
  }
  const box=dockBox(layout).filter(item=>item!==id);
  const order=orderedTools(layout.order).map(tool=>tool.id).filter(item=>item!==key||tray==="box"&&creationTools.some(t=>t.id===item));
  if(tray==="box"){
    const at=before?box.indexOf(before):-1;
    box.splice(at<0?box.length:at,0,id);
    hidden=setDockVisible(hidden,["table"],true);
  }else if(creationById.has(key as CreationId)){
    const at=before&&["tool-select","tool-hand","tool-multi"].includes(before)?0:
      before?order.indexOf(commandKeys.get(before) as CreationId):-1;
    order.splice(at<0?order.length:at,0,key as CreationId);
  }
  return {...layout,hidden,order:sameOrder(order,creationTools.map(tool=>tool.id))&&!layout.order.length?[]:order,
    toolbox:sameOrder(box,defaultToolbox)?undefined:box};
}

export function moveDockTool(layout:DockLayout,from:CreationId,to:CreationId):readonly CreationId[]{
  const ids=orderedTools(layout.order).map(tool=>tool.id);
  const visible=ids.filter(id=>!layout.hidden.includes(id));
  const start=visible.indexOf(from),end=visible.indexOf(to);
  if(start===end||start<0||end<0)return layout.order;
  visible.splice(start,1);
  visible.splice(end,0,from);
  // Fill the visible slots in their new order, keeping hidden tools at their old indices.
  let next=0;
  return ids.map(id=>layout.hidden.includes(id)?id:visible[next++]);
}

export function sameDockLayout(a:DockLayout,b:DockLayout):boolean{
  return a.classic?.labels===b.classic?.labels&&a.classic?.keys===b.classic?.keys&&
    sameOrder(a.order,b.order)&&sameOrder(dockBox(a),dockBox(b))&&
    dockKeys.every(key=>a.hidden.includes(key)===b.hidden.includes(key));
}

function isRecord(value:unknown):value is Record<string,unknown>{
  return value!==null&&typeof value==="object"&&!Array.isArray(value);
}
export function parseDockLayout(value:unknown,android=false):DockLayout{
  // In saved layouts an explicit empty hidden list means "show everything".
  // Empty legacy arrays and damaged lists have no usable display preference.
  const legacy=Array.isArray(value)?value.filter(id=>!["select","multi","undo","redo"].includes(id)):undefined;
  const {hidden,order,toolbox}=isRecord(value)?value:{hidden:legacy};
  const known=Array.isArray(hidden)?dockKeys.filter(key=>hidden.includes(key)):[];
  const explicit=known.length>0||!legacy&&Array.isArray(hidden)&&hidden.length===0;
  const layout:DockLayout={hidden:explicit?known:defaultDockLayout(android).hidden,order:parseOrder(order)};
  const classic=isRecord(value)?classicOverride(value.classic):undefined;
  if(classic)layout.classic=classic;
  if(!Array.isArray(toolbox)){
    layout.order=layout.order.filter(id=>!toolboxTools.some(tool=>tool.id===id));
    return layout;
  }
  const saved=toolbox.filter(id=>commandKeys.has(id)&&canBox(id));
  if(!layout.order.includes("todo")&&!layout.hidden.includes("todo"))includeTodo(saved);
  const box=new Set<string>(saved);
  const pinned=toolboxTools.filter(t=>!box.has(t.command));
  if(layout.order.length||pinned.length){
    layout.order=orderedTools([...layout.order,...pinned.map(t=>t.id)])
      .filter(t=>!("command" in t)||!box.has(t.command)).map(t=>t.id);
  }
  if(!sameOrder([...box],defaultToolbox))layout.toolbox=[...box];
  return layout;
}

export const dockStorageKey="mg-canvas:workspace-dock";
export function defaultDockLayout(android:boolean):DockLayout{
  return {hidden:android?["history","labels","keys"]:["labels","keys"],order:[]};
}
export function parseDockPreferences(raw:string|null,android=false):DockSettings{
  let value:unknown;
  try{if(raw)value=JSON.parse(raw);}catch{/* Fall back to the platform defaults. */}
  const layouts:SavedDockLayout[]=[],names=new Set<string>();
  if(isRecord(value)&&Array.isArray(value.layouts))for(const item of value.layouts){
    if(!isRecord(item)||typeof item.name!=="string")continue;
    const name=item.name.trim();
    if(!name||names.has(name))continue;
    names.add(name);
    layouts.push({name,...parseDockLayout(item,android)});
  }
  return {...parseDockLayout(value,android),layouts};
}
export function loadDockPreferences(android=false):DockSettings{
  try{return parseDockPreferences(window.localStorage.getItem(dockStorageKey),android);}
  catch{return parseDockPreferences(null,android);}
}
export function saveDockPreferences(settings:DockSettings):boolean{
  try{window.localStorage.setItem(dockStorageKey,JSON.stringify(settings));return true;}
  catch{return false;}
}
