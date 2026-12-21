// The rail and its preview share the same order. The settings list groups by purpose instead.
export const creationSections=[
  [
    {id:"shapes",label:"图形",icon:"shapes",title:"图形",controls:"shape-palette"},
    {id:"connect",label:"连接",icon:"connect",title:"连接与箭头",controls:"connect-tools"},
    {id:"mind",label:"脑图",icon:"mind",title:"新建脑图"},
  ],[
    {id:"document",label:"文档",icon:"document",title:"放置 Markdown 文档"},
    {id:"sticky",label:"便签",icon:"sticky",title:"单击放置浅黄便签，拖动指定大小，选「无底色」写文字",controls:"sticky-palette"},
    {id:"table",label:"表格",icon:"table",title:"表格、甘特图与日历",controls:"table-options"},
    {id:"interactions",label:"组件",icon:"interactions",title:"添加交互组件",controls:"component-shelf"},
    {id:"section",label:"区域框",icon:"section",title:"绘制区域框"},
  ],[
    {id:"path",label:"路径",icon:"path",title:"逐点绘制矢量路径"},
    {id:"ink",label:"手写",icon:"ink-pen",title:"手写",controls:"ink-tools"},
    {id:"image",label:"图片",icon:"image",title:"导入 PNG、JPEG 或静态 WebP"},
  ],
] as const;
const creationTools=creationSections.flat();
const creationById=new Map(creationTools.map(tool=>[tool.id,tool]));
export type CreationId=typeof creationTools[number]["id"];
export const dockTools=[
  ...creationTools,
  {id:"element-notes",label:"备注",icon:"note"},
] as const;

const toolIds=dockTools.map(tool=>tool.id);
const options=["hand","history","labels","keys"] as const;
const dockKeys=[...toolIds,...options];
export type DockTool=typeof dockTools[number]["id"];
export type DockKey=typeof dockKeys[number];
/** New tools start visible on existing installations. */
export type DockPreferences=readonly DockKey[];
/** Empty order keeps the original phone shortcuts. Explicit ordering also sets their priority. */
export type DockLayout={hidden:DockPreferences;order:readonly CreationId[]};
export type SavedDockLayout=DockLayout&{name:string};
export type DockSettings=DockLayout&{layouts:readonly SavedDockLayout[]};

export const dockGroups:readonly {label:string;tools:readonly DockTool[]}[]=[
  {label:"图示与结构",tools:["shapes","connect","mind","section"]},
  {label:"文字与记录",tools:["document","sticky","table","element-notes"]},
  {label:"绘制与素材",tools:["path","ink","image","interactions"]},
];
export const dockPresets:readonly {id:"all"|"notes"|"flow"|"draw";label:string;tools:readonly DockTool[]}[]=[
  {id:"all",label:"全部工具",tools:toolIds},
  {id:"notes",label:"灵感速记",tools:["document","sticky","table","ink","image","element-notes"]},
  {id:"flow",label:"流程脑图",tools:["shapes","connect","mind","section","sticky","element-notes","image"]},
  {id:"draw",label:"自由绘图",tools:["shapes","path","ink","image","sticky"]},
];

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
  for(const id of creationById.keys())ids.add(id);
  return [...ids];
}

export function orderedTools(order:readonly CreationId[]){
  const ids=parseOrder(order);
  return ids.length?ids.map(id=>creationById.get(id)!):creationTools.slice();
}

const phonePriority:readonly CreationId[]=["shapes","sticky","connect","mind"];
export function phoneTools({hidden,order}:DockLayout){
  // Fill vacated shortcuts with the next enabled tool, without changing the default creation menu.
  return orderedTools(order.length?order:phonePriority).filter(tool=>!hidden.includes(tool.id)).slice(0,phonePriority.length);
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
  return a.order.length===b.order.length&&a.order.every((id,i)=>id===b.order[i])&&
    dockKeys.every(key=>a.hidden.includes(key)===b.hidden.includes(key));
}

function isRecord(value:unknown):value is Record<string,unknown>{
  return value!==null&&typeof value==="object"&&!Array.isArray(value);
}
function parseLayout({hidden,order}:Record<string,unknown>):DockLayout{
  return {hidden:Array.isArray(hidden)?dockKeys.filter(key=>hidden.includes(key)):[],order:parseOrder(order)};
}

export const dockStorageKey="mg-canvas:workspace-dock";
export function parseDockPreferences(raw:string|null):DockSettings{
  let value:unknown;
  try{if(raw)value=JSON.parse(raw);}catch{/* Unreadable preferences fall back to the full dock. */}
  // Earlier versions stored just the array of hidden keys.
  const data:Record<string,unknown>=isRecord(value)?value:{hidden:value};
  const layouts:SavedDockLayout[]=[],names=new Set<string>();
  if(Array.isArray(data.layouts))for(const item of data.layouts){
    if(!isRecord(item)||typeof item.name!=="string")continue;
    const name=item.name.trim();
    if(!name||names.has(name))continue;
    names.add(name);
    layouts.push({name,...parseLayout(item)});
  }
  return {...parseLayout(data),layouts};
}
export function loadDockPreferences():DockSettings{
  try{return parseDockPreferences(window.localStorage.getItem(dockStorageKey));}
  catch{return parseDockPreferences(null);}
}
export function saveDockPreferences(settings:DockSettings):boolean{
  try{window.localStorage.setItem(dockStorageKey,JSON.stringify(settings));return true;}
  catch{return false;}
}
