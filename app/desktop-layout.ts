import {classicOverride,type DockAppearance,type DockFlags} from "./dock-style.ts";
import {isTauri} from "@tauri-apps/api/core";
import {usesWindowsProjectFiles} from "./desktop-bridge.ts";
import {englishMode,tr} from "./i18n.ts";
import {commandOf,dockBox,dockStorageKey,dockTools,loadDockPreferences,parseDockLayout,primaryTools,toolboxTools,type DockLayout} from "./dock-preferences.ts";
import {canBox,defaultToolbox,includeTool,moreActions,viewActions} from "./toolbox.ts";
import {geometryArrangeGroups,layerArrangeGroup,type DesktopMenuCommand} from "./desktop-menus.ts";

export const zoneIds=["menuLeft","menuRight","topLeft","topRight","bottomLeft","bottomRight","center"] as const;
export type ZoneId=typeof zoneIds[number];
export type DesktopLayout=DockAppearance&DockFlags&{
  zones:Record<ZoneId,string[]>;
  more?:string[];
  toolbox:string[];
  hidden:string[];
  edge:"top"|"bottom";
  panels:{components:"left"|"right";properties:"left"|"right";hideComponents:boolean;hideProperties:boolean};
};
export type LayoutItem={id:string;label:string;group:string;icon?:string};
export type LayoutPreset={name:string;layout:DesktopLayout};
export type LayoutSnapshot={layout:DesktopLayout;revision:number;custom:boolean};
export const layoutKey="mg-canvas:desktop-layout";
export const layoutPresetsKey="mg-canvas:desktop-layout-presets";

// Command identifiers are stable across languages. This catalogue is built only when
// a saved layout needs validating or the user opens the editor, never per selection.
// Registry entries must have a working command on this host.
const offline=typeof window!=="undefined"&&!isTauri();
const shared=offline&&typeof document!=="undefined"&&!!document.querySelector('meta[name="mgcanvas-join"]');
const windows=typeof window==="undefined"||!offline&&usesWindowsProjectFiles();
let catalog:{english:boolean;items:LayoutItem[];ids:Set<string>}|undefined;
function registry(){
  if(catalog?.english===englishMode)return catalog;
  const items:LayoutItem[]=[];
  function add(group:string,entries:readonly (readonly [string,string,string])[]){
    for(const [id,label,icon] of entries){
      if(offline&&(id==="cmd:desktop-legacy-open"||id==="cmd:project-open"))continue;
      items.push({id,label,icon,group});
    }
  }
  add(tr("主菜单"),[
    ["home",tr("最近打开"),"history"],["file",tr("文件"),"file"],["edit",tr("编辑"),"edit"],
    ["arrange",tr("排列"),"layers"],["export",tr("导出"),"upload"],
    ["filename",tr("文件名"),"document"],["status",tr("保存状态"),"check"],offline&&!shared?["toggle-layers",tr("图层"),"layers"]:["share",tr("共享"),"people"],
    ["zen",tr("禅模式"),"zen"],["fullscreen",tr("切换全屏"),"fullscreen"],["settings",tr("设置"),"settings"],
  ]);
  if(windows)add(tr("主菜单"),[
    ["desktop-embed",tr("嵌入桌面"),"display"],["desktop-always-on-top",tr("始终置顶"),"sticker-pin"],
  ]);
  add(tr("画布"),[
    ["properties",tr("属性面板"),"properties"],["board-find",tr("查找画板"),"search"],["fit",tr("适配画布"),"fit"],
    ["zoom-out",tr("缩小"),"minus"],["zoom-reset",tr("缩放比例，恢复 100%"),"ratio"],["zoom-in",tr("放大"),"plus"],
    ["announcement",tr("公告"),"megaphone"],["undo",tr("撤销"),"undo"],["redo",tr("重做"),"redo"],
    ["theme",tr("切换明暗模式"),"sun"],["customize",tr("自定义界面"),"sliders"],
  ]);
  add(tr("画布工具"),[
    ["tool-select",tr("选择"),"pointer"],["tool-hand",tr("平移"),"hand"],["tool-multi",tr("多选"),"select"],
    ...dockTools.map(tool=>["tool-"+tool.id,tool.label,tool.icon] as const),
  ]);
  add(tr("工具箱"),toolboxTools.map(t=>[t.command,t.label,t.icon] as const));
  add(tr("文件"),[
    ["cmd:project-new",tr("新建画板"),"plus"],["cmd:open-project",tr("打开文件"),"file"],
    ["cmd:project-open",tr("导入为副本"),"import"],["cmd:save",tr("保存"),"save"],["cmd:desktop-save-as",tr("另存为…"),"save"],
    ["cmd:mind-import-file",tr("导入脑图…"),"mind"],["cmd:desktop-legacy-open",tr("打开旧版现场"),"history"],
    ["cmd:practice-start",tr("入门练习"),"layers"],
  ]);
  add(tr("导出"),[
    ["cmd:project-print",tr("打印预览"),"print"],
    ["cmd:project-export",tr("导出工程文件"),"file"],["cmd:project-export-editable",tr("导出易读工程"),"file"],
    ["cmd:project-export-markdown",tr("导出为 Markdown"),"upload"],
    ["cmd:project-export-png",tr("导出画板为 PNG"),"image"],["cmd:project-export-html",tr("导出画板为 HTML"),"code"],
    ["cmd:mind-export-pdf",tr("导出脑图 PDF"),"upload"],["cmd:mind-export-svg",tr("导出脑图 SVG"),"upload"],
    ["cmd:mind-export-pptx",tr("导出脑图 PowerPoint"),"upload"],
  ]);
  function menu(group:string,entries:readonly (readonly [DesktopMenuCommand,string,string?])[]){
    for(const [id,label] of entries)items.push({id:"cmd:"+id,label,group,icon:id==="separate"?"geometry":id});
  }
  menu(tr("编辑"),[
    ["cut",tr("剪切")],["copy",tr("复制")],["paste",tr("粘贴")],["duplicate",tr("创建副本")],
    ["delete",tr("删除")],["select-all",tr("全选可见对象")],["copy-board-markdown",tr("复制整板为 Markdown")],
  ]);
  menu(tr("排列"),[
    ...layerArrangeGroup,...geometryArrangeGroups.flat(),
    ["group",tr("创建分组")],["ungroup",tr("取消分组")],["enter",tr("编辑分组")],["leave",tr("退出隔离")],
    ["separate",tr("分开已有重叠…")],["lock",tr("锁定或解锁所选对象")],["unlock",tr("解锁所选对象")],
    ["unlock-all",tr("解锁全部对象")],["wrap-section",tr("为选区创建区域框")],
    ["topic-align-left",tr("节点文字左对齐")],["topic-align-center",tr("节点文字居中")],["topic-align-right",tr("节点文字右对齐")],
  ]);
  return catalog={english:englishMode,items,ids:new Set(items.map(item=>item.id))};
}
export function desktopItems():LayoutItem[]{return registry().items;}

export function defaultLayout():DesktopLayout{
  const touch=typeof window!=="undefined"&&window.matchMedia?.("(any-pointer: coarse)").matches;
  const hidden=touch?[]:["tool-multi"];
  if(!touch||!window.matchMedia("(pointer: coarse)").matches)hidden.push("board-find");
  return {
    zones:{
      menuLeft:["home","file","edit","arrange","export","filename","status"],
      menuRight:windows?["share"]:[offline&&!shared?"toggle-layers":"share",...viewActions],
      topLeft:[],topRight:["properties","board-find","fit","zoom-out","zoom-reset","zoom-in"],
      bottomLeft:["announcement","undo","redo"],bottomRight:["theme"],
      center:["tool-select","tool-hand","tool-multi",...dockTools.map(tool=>"tool-"+tool.id),"customize"],
    },
    ...(windows?{more:[...moreActions]}:{}),
    toolbox:[...defaultToolbox],
    hidden,edge:"bottom",
    panels:{components:"left",properties:"right",hideComponents:false,hideProperties:false},
    labels:false,keys:false,
  };
}

function record(value:unknown):value is Record<string,unknown>{
  return value!==null&&typeof value==="object"&&!Array.isArray(value);
}
function parse(raw:string|null):unknown{
  if(raw)try{return JSON.parse(raw);}catch{/* An unreadable record must not strand the settings button. */}
}
function isCustom(layout:DesktopLayout){
  return JSON.stringify(layout)!==JSON.stringify(defaultLayout());
}

// Use only the active legacy selection. Named presets share its old JSON envelope
// but are not validated, converted, or written until the layout editor needs them.
export function migrate(old:unknown):LayoutSnapshot{
  const layout=defaultLayout();
  if(!old)return {layout,custom:false,revision:0};
  const prefs=parseDockLayout(old),{hidden}=prefs;
  if(hidden.includes("hand"))layout.hidden.push("tool-hand");
  if(hidden.includes("history"))layout.hidden.push("undo","redo");
  for(const {id} of dockTools)if(hidden.includes(id))layout.hidden.push("tool-"+id);
  layout.labels=!hidden.includes("labels");
  layout.keys=!hidden.includes("keys");
  if(prefs.classic)layout.classic=prefs.classic;
  if(record(old)){
    const box=dockBox(prefs);
    const ids=primaryTools(prefs).map(commandOf);
    const row=layout.zones.center;
    row.splice(row.indexOf("tool-"+dockTools[0].id),dockTools.length-1,...ids);
    layout.zones.center=row.filter(id=>!box.includes(id));
    layout.zones.bottomLeft=layout.zones.bottomLeft.filter(id=>!box.includes(id));
    layout.toolbox=[...box];
    if(box.includes("tool-multi")&&!prefs.hidden.includes("multi"))layout.hidden=layout.hidden.filter(id=>id!=="tool-multi");
    for(const tool of toolboxTools)if(prefs.hidden.includes(tool.id))layout.hidden.push(tool.command);
    for(const id of ["select","multi","undo","redo"] as const)if(prefs.hidden.includes(id)){
      const key=id==="select"||id==="multi"?"tool-"+id:id;
      if(!layout.hidden.includes(key))layout.hidden.push(key);
    }
  }
  return {layout,custom:isCustom(layout),revision:0};
}

function restoreToolbox(raw:Record<string,unknown>,seen:Set<string>,ids:ReadonlySet<string>){
  // The box has no separate desktop row. Older snapshots only know the
  // seven workspace zones, so their missing toolbox gets its full contents.
  const box:string[]=[];
  if(Array.isArray(raw.toolbox))for(const id of raw.toolbox){
    if(!ids.has(id)||seen.has(id)||!canBox(id))continue;
    seen.add(id);box.push(id);
  }
  if(Array.isArray(raw.toolbox))for(const id of ["tool-todo","tool-tier"] as const){
    if(!seen.has(id)){includeTool(box,id);seen.add(id);}
  }
  const hidden=new Set<string>();
  for(const id of defaultToolbox)if(!seen.has(id)){
    box.push(id);seen.add(id);
    if(Array.isArray(raw.toolbox))hidden.add(id);
  }
  return {box,hidden};
}

function restoreMore(value:unknown,zones:DesktopLayout["zones"],seen:Set<string>){
  // Only fold the old stock group. Leave individually moved commands in place.
  const right=zones.menuRight;
  if(!Array.isArray(value)&&viewActions.every((id,i)=>right.at(i-viewActions.length)===id)){
    for(const id of right.splice(-viewActions.length))seen.delete(id);
  }
  const more:string[]=[];
  for(const id of [...(Array.isArray(value)?value:[]),...moreActions]){
    if(!moreActions.includes(id)||seen.has(id))continue;
    seen.add(id);more.push(id);
  }
  return more;
}

export function repair(raw:unknown):DesktopLayout{
  const result=defaultLayout();
  if(!record(raw)||!record(raw.zones))return result;
  const defaults=result.zones,seen=new Set<string>(),ids=registry().ids;
  const zones={...defaults};
  for(const key of zoneIds){
    const values=raw.zones[key],accepted:string[]=[];
    if(Array.isArray(values))for(const value of values){
      // Preserve a save shortcut moved out of the old default toolbar.
      if(value==="save"&&key==="menuLeft")continue;
      const id=value==="save"?"cmd:save":value;
      if(!ids.has(id)||seen.has(id))continue;
      seen.add(id);
      accepted.push(id);
    }
    zones[key]=accepted;
  }
  const {box,hidden}=restoreToolbox(raw,seen,ids);
  result.toolbox=box;
  if(windows)result.more=restoreMore(raw.more,zones,seen);
  if(Array.isArray(raw.hidden))for(const value of raw.hidden){
    const id=value==="save"?"cmd:save":value;
    if(seen.has(id)&&id!=="settings")hidden.add(id);
  }
  // Preserve deliberately empty regions. Absent controls stay recoverable in the
  // editor, while missing or damaged regions get their usual controls back.
  for(const key of zoneIds)for(const id of defaults[key])if(!seen.has(id)){
    zones[key].push(id);
    if(id!=="settings"&&(Array.isArray(raw.zones[key])||result.hidden.includes(id)))hidden.add(id);
  }
  result.zones=zones;
  result.hidden=[...hidden];
  if(raw.edge==="top")result.edge="top";
  if(record(raw.panels)){
    if(raw.panels.components==="right")result.panels.components="right";
    if(raw.panels.properties==="left")result.panels.properties="left";
    result.panels.hideComponents=raw.panels.hideComponents===true;
    result.panels.hideProperties=raw.panels.hideProperties===true;
  }
  result.labels=raw.labels===true;
  result.keys=raw.keys===true;
  const classic=classicOverride(raw.classic);
  if(classic)result.classic=classic;
  return result;
}

function revision(value:unknown){
  return typeof value==="number"&&Number.isSafeInteger(value)&&value>0?value:0;
}
function current(store:Storage,key:string){
  const value=parse(store.getItem(key));
  return record(value)?value:{};
}
export function readLayout(legacy?:DockLayout):LayoutSnapshot{
  try{
    const store=window.localStorage,saved=current(store,layoutKey);
    if(saved.version===1){
      const layout=repair(saved.layout);
      return {layout,revision:revision(saved.revision),custom:saved.layout!==null&&isCustom(layout)};
    }
    return migrate(legacy??parse(store.getItem(dockStorageKey)));
  }catch{return migrate(legacy);}
}

export async function saveLayout(layout:DesktopLayout,expectedRevision:number):Promise<"ok"|"conflict"|"error">{
  try{
    const snapshot=repair(layout);
    // A reset still supersedes older revisions and legacy preferences. A small
    // tombstone also lets the next launch use the stock controls without projection.
    const active=isCustom(snapshot)?snapshot:null;
    return await window.navigator.locks.request<"ok"|"conflict"|"error">(layoutKey,()=>{
      const store=window.localStorage,saved=current(store,layoutKey);
      // A downgrade must never replace data it does not understand.
      if(saved.version!==undefined&&saved.version!==1)return "error";
      const before=saved.version===1?revision(saved.revision):0;
      if(expectedRevision!==before)return "conflict";
      if(before===Number.MAX_SAFE_INTEGER)return "error";
      store.setItem(layoutKey,JSON.stringify({version:1,revision:before+1,layout:active}));
      return "ok";
    });
  }catch{return "error";}
}

function presets(value:unknown):LayoutPreset[]{
  const result:LayoutPreset[]=[],names=new Set<string>();
  if(Array.isArray(value))for(const entry of value){
    if(!record(entry)||typeof entry.name!=="string"||!record(entry.layout)||!record(entry.layout.zones))continue;
    const name=entry.name.trim();
    if(!name||names.has(name))continue;
    names.add(name);
    result.push({name,layout:repair(entry.layout)});
  }
  return result;
}

let lastPresets:{store:Storage;revision:number}|undefined;
export function readLayoutPresets():LayoutPreset[]{
  try{
    const store=window.localStorage,saved=current(store,layoutPresetsKey);
    lastPresets={store,revision:revision(saved.revision)};
    if(saved.version===1)return presets(saved.layouts);
    return loadDockPreferences().layouts.map(item=>({name:item.name,layout:migrate(item).layout}));
  }catch{return [];}
}
export function saveLayoutPresets(layouts:LayoutPreset[]):boolean{
  try{
    const store=window.localStorage,saved=current(store,layoutPresetsKey);
    if(saved.version!==undefined&&saved.version!==1)return false;
    const before=revision(saved.revision);
    if(before===Number.MAX_SAFE_INTEGER||lastPresets?.store===store&&lastPresets.revision!==before)return false;
    store.setItem(layoutPresetsKey,JSON.stringify({version:1,revision:before+1,layouts:presets(layouts)}));
    lastPresets={store,revision:before+1};
    return true;
  }catch{return false;}
}
