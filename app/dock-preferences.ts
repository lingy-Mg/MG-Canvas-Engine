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
export const dockTools=[
  ...creationSections.flat(),
  {id:"element-notes",label:"备注",icon:"note"},
] as const;

const toolIds=dockTools.map(tool=>tool.id);
const options=["hand","history","labels","keys"] as const;
const dockKeys=[...toolIds,...options];
export type DockTool=typeof dockTools[number]["id"];
export type DockKey=typeof dockKeys[number];
/** Only hidden items are stored. New tools start visible on existing installations. */
export type DockPreferences=readonly DockKey[];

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

export const dockStorageKey="mg-canvas:workspace-dock";
export function parseDockPreferences(raw:string|null):DockPreferences{
  if(!raw)return [];
  try{
    const hidden:unknown=JSON.parse(raw);
    if(Array.isArray(hidden))return dockKeys.filter(key=>hidden.includes(key));
  }catch{/* Unreadable preferences fall back to the full dock. */}
  return [];
}
export function loadDockPreferences():DockPreferences{
  try{return parseDockPreferences(window.localStorage.getItem(dockStorageKey));}
  catch{return [];}
}
export function saveDockPreferences(hidden:DockPreferences):boolean{
  try{window.localStorage.setItem(dockStorageKey,JSON.stringify(hidden));return true;}
  catch{return false;}
}
