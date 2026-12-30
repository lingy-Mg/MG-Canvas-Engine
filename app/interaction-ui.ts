import {localized,tr} from "./i18n.ts";
import type {Point} from "../core/geometry.ts";
import type {EditorSession} from "../session/editor.ts";
import type {Reference,Field,Interaction} from "../core/interactions.ts";
import type {Write} from "../features/interaction-edits.ts";
export type NativePlan=(tx:import("../core/history.ts").Transaction,ops:readonly unknown[])=>import("../core/history.ts").Transaction;
export type Host={
  webGuest?:boolean;
  workspaceMode:import("./react/workspace-ui.ts").WorkspaceUI["mode"];
  showGantt:(point:Point,control?:Interaction,id?:string,task?:Reference)=>void;
  componentDock:import("./component-dock.ts").ComponentDock;
  reserveDrawer?:(panel:HTMLElement,signal:AbortSignal)=>void;
  browseControls?:(container:HTMLElement,signal:AbortSignal)=>{layout:(left:boolean)=>void;cancel:()=>void;menu:HTMLDetailsElement};
  prepareComponentDrag?:()=>void;
  drawPrototype?:(entry:import("../features/prototype-shapes.ts").PrototypeShape,first?:Point)=>void;
  placeWeb?:(at?:Point)=>void;
  web?:Pick<ReturnType<typeof import("./web-layer.ts").webLayer>,"subscribe"|"status"|"prepare">;
  native:NativePlan;ready:()=>boolean;nativeFaces:(ids:ReadonlySet<string>)=>void;covered:(id:string)=>boolean;
  copyPackage?:(doc:import("../core/document.ts").BoardDocument)=>Promise<void>;
  componentVault?:()=>import("../features/image-assets.ts").AssetVault;
  componentBitmap?:(image:string,owner:string)=>CanvasImageSource|undefined;
  sampleFrames?:(args:Record<string,unknown>,signal:AbortSignal)=>Promise<{
    png:Blob;metadata:{width:number;height:number;plannedWrites:number};save:()=>Promise<string|null>;
  }>;
  animation:(frame?:import("../features/interaction-animation.ts").AnimationFrame)=>void;
  componentGeometry?:(enabled:()=>boolean,locate?:()=>void)=>import("./geometry-properties.ts").GeometryProperties|undefined;
  componentInspector?:(panel:import("./component-selection.ts").ComponentInspector)=>void;
  componentMenu:(id:string,client:Point)=>void;
  guard:(action:string)=>{summary:string;check:()=>void}|undefined;
  request:(action:string,attachment?:string)=>boolean;
  selection:(id:string)=>import("../features/table.ts").CellRange|undefined;editor:EditorSession;canvas:HTMLCanvasElement;signal:AbortSignal;
  outline:(ref:Reference,query?:string)=>void;child:(ref:Reference,name:string,date:string,end:string)=>boolean;mask:(hidden?:ReadonlySet<string>)=>void;
  locate:(ref:Reference,range?:import("../features/table.ts").CellRange)=>void;hit:(event:PointerEvent)=>Reference|undefined;notify:(message:string,announce?:boolean)=>void};
export type Request={point:Point;kind?:"components"|"automation"|"restore"|"gantt"|"gantt-settings";task?:Reference;palette?:boolean;id?:string};
export type Apply=(writes:Write[],label?:string)=>boolean;
export const names:Record<Field,string>=localized(()=>({
  completed:tr("完成状态"),status:tr("工作状态"),progress:tr("进度 %"),date:tr("开始日"),endDate:tr("结束日"),duration:tr("工期（天）"),
  count:tr("完成数 / 总数"),owner:tr("负责人"),priority:tr("优先级"),tags:tr("标签"),text:tr("标题或正文"),note:tr("备注"),
  description:tr("区域说明"),strokeWidth:tr("线宽"),strike:tr("删除线"),disabled:tr("停用控件"),fill:tr("填充色"),stroke:tr("线条色"),color:tr("文字色"),value:tr("控件值")
}));
export function el<K extends keyof HTMLElementTagNameMap>(tag:K,text="",className=""){
  const node=document.createElement(tag);
  if(text)node.textContent=text;
  if(className)node.className=className;
  return node;
}
export function btn(label:string,run:()=>void,className=""){
  const node=el("button",label,className);node.type="button";node.onclick=()=>run();return node;
}
export function input(value="",type="text",placeholder=""){
  const node=el("input");node.type=type;node.value=value;node.placeholder=placeholder;
  node.autocomplete="off";return node;
}
export function choose(items:Record<string,string>,selected?:string){
  const node=el("select");
  for(const [value,label] of Object.entries(items))node.add(new Option(label,value));
  if(selected!==undefined&&Object.hasOwn(items,selected))node.value=selected;
  return node;
}
export function labelled(label:string,...nodes:HTMLElement[]){
  for(const node of nodes)if(node.matches("input,select,textarea"))node.setAttribute("aria-label",label);
  const box=el("label");box.append(el("span",label),...nodes);return box;
}
export function row(...nodes:HTMLElement[]){
  const line=el("div","","mi-row");line.append(...nodes);return line;
}
export function dialog(host:Pick<Host,"signal"|"canvas"|"editor">,title:string,kind=""){
  const panel=el("dialog","","mi-panel "+kind),body=el("div","","mi-body"),foot=el("footer"),message=el("output");
  const close=()=>{
    if(panel.open)panel.close();
    panel.remove();
    if(!host.signal.aborted&&!document.querySelector("dialog[open]")&&generation===host.editor.generation)
      host.canvas.focus({preventScroll:true});
  };
  const header=el("header");
  const x=btn("×",close,"mi-close");x.setAttribute("aria-label",tr("关闭"));
  header.append(el("h2",title),x);
  message.setAttribute("role","status");panel.setAttribute("aria-label",title);
  panel.append(header,body,message,foot);
  const generation=host.editor.generation;
  const unlisten=host.editor.listen(()=>{if(generation!==host.editor.generation)close();});
  const lifetime=new AbortController();
  host.signal.addEventListener("abort",close,{once:true});
  panel.onclose=()=>{unlisten();lifetime.abort();host.signal.removeEventListener("abort",close);panel.remove();};
  panel.onkeydown=e=>{
    if(e.key!=="Escape"||e.isComposing)e.stopPropagation();
    if(e.repeat&&e.target instanceof HTMLButtonElement&&(e.key==="Enter"||e.key===" "))e.preventDefault();
  };
  document.body.append(panel);panel.showModal();
  const error=(e:unknown)=>{message.textContent=e instanceof Error?e.message:String(e);};
  return {panel,body,foot,close,error,signal:lifetime.signal,message,header};
}
